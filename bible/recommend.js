/*!
 * 2027년 기도노트 · 추천 말씀 매칭 엔진 (프로토타입)
 * - 데이터: topics_index.json (개역한글판 1961 원문, 대한성서공회)
 * - 의존성 0 · 네트워크 추가 요청 0 · 약 25KB(gzip ~19KB) 인덱스만 있으면 브라우저에서 즉시 동작.
 * - 사용법(브라우저):
 *     const r = PrayerVerse.recommend(window.TOPICS_INDEX, "아이 시험 잘 보게 해주세요", 0);
 *     r.primary.text / r.primary.ref("여호수아 1:9") / r.also
 *   "다른 말씀 보기"를 누를 때마다 offset을 1씩 올려 다시 부른다.
 *
 * 점수 규칙(투명·결정적):
 *   1) 기도제목 문장(공백·문장부호 제거)에서 각 주제의 keywords 가 몇 개 걸리는지 센다(주제 점수).
 *      '시험'과 '시험잘'처럼 겹치는 말이 있어도, 정규화한 말이 다르면 각각 센다.
 *   2) 1등 주제 + (1등 점수의 0.5배 이상인) 최대 2개 주제까지 후보로 삼는다.
 *   3) 후보 구절 점수 = 주제 점수 + (기도제목에 걸린 tags 수 × 2) + 큐레이션 우선순위(1 - index*0.05).
 *   4) 1등 주제의 최고 구절을 먼저, 다른 주제의 최고 구절은 점수가 1등의 0.72배 이상일 때만
 *      한 구절씩 번갈아 담아 1~3구절을 고른다.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.PrayerVerse = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var STRIP = /[\s.,!?~·…'"“”‘’()\[\]{}<>:;\/\\|\-_=+*&^%$#@`]+/g;

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(STRIP, '');
  }

  function hashStr(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul ? Math.imul(h, 16777619) : (h * 16777619);
      h = h >>> 0;
    }
    return h >>> 0;
  }

  function hitCount(list, textNorm) {
    var count = 0;
    var seen = {};
    var hits = [];
    for (var i = 0; i < (list || []).length; i++) {
      var word = list[i];
      var nw = norm(word);
      if (nw && !seen[nw] && textNorm.indexOf(nw) !== -1) {
        seen[nw] = true;
        count += 1;
        hits.push(word);
      }
    }
    return { count: count, hits: hits };
  }

  function findTopic(index, id) {
    for (var i = 0; i < index.topics.length; i++) {
      if (index.topics[i].id === id) return index.topics[i];
    }
    return index.topics[index.topics.length - 1];
  }

  /**
   * @param {object} index topics_index.json 객체
   * @param {string} text  기도제목 문자열
   * @param {number} [offset] "다른 말씀 보기" 횟수 (0부터)
   */
  function recommend(index, text, offset) {
    offset = Math.max(0, parseInt(offset, 10) || 0);
    var tNorm = norm(text);
    var matched = false;
    var scored = [];
    var i, k;

    for (i = 0; i < index.topics.length; i++) {
      var topic = index.topics[i];
      var kw = hitCount(topic.keywords, tNorm);
      if (kw.count > 0) {
        scored.push({ topic: topic, score: kw.count, hits: kw.hits, order: i });
      }
    }
    scored.sort(function (a, b) {
      return (b.score - a.score) || (a.order - b.order);
    });

    var selected = [];
    if (scored.length > 0) {
      matched = true;
      var topScore = scored[0].score;
      for (i = 0; i < scored.length && selected.length < 3; i++) {
        if (i === 0 || scored[i].score >= topScore * 0.5) selected.push(scored[i]);
      }
    } else {
      var fb = findTopic(index, index.fallback || 'daily');
      selected.push({ topic: fb, score: 0, hits: [], order: null });
    }

    // 주제별 후보 구절 점수 계산
    var byTopic = [];
    var seenRef = {};
    var globalBest = -1;
    for (i = 0; i < selected.length; i++) {
      var entry = selected[i];
      var list = [];
      for (k = 0; k < entry.topic.verses.length; k++) {
        var v = entry.topic.verses[k];
        var key = v.short || v.ref;
        if (seenRef[key]) continue;
        seenRef[key] = true;
        var tag = hitCount(v.tags, tNorm);
        var score = entry.score + tag.count * 2 + Math.max(0, 1 - k * 0.05);
        list.push({
          ref: v.ref, short: v.short, text: v.text, tags: v.tags || [],
          topicId: entry.topic.id, topicLabel: entry.topic.label, topicEmoji: entry.topic.emoji,
          score: score, matchedTags: tag.hits, _order: list.length
        });
      }
      list.sort(function (a, b) {
        return (b.score - a.score) || (b.matchedTags.length - a.matchedTags.length) || (a._order - b._order);
      });
      if (list.length) {
        if (list[0].score > globalBest) globalBest = list[0].score;
        byTopic.push({ topic: entry.topic, list: list });
      }
    }

    // 1등 주제 + (점수가 1등의 0.72배 이상인 다른 주제)를 번갈아 담는다.
    var eligible = [];
    for (i = 0; i < byTopic.length; i++) {
      if (i === 0 || byTopic[i].list[0].score >= globalBest * 0.72) eligible.push(byTopic[i]);
    }
    var pool = [];
    for (var round = 0; pool.length < 8 && round < 20; round++) {
      var added = false;
      for (i = 0; i < eligible.length && pool.length < 8; i++) {
        if (round < eligible[i].list.length) {
          pool.push(eligible[i].list[round]);
          added = true;
        }
      }
      if (!added) break;
    }
    if (!pool.length) pool = [byTopic[0].list[0]];

    var start = offset % pool.length;
    function pick(pos) {
      var item = pool[pos % pool.length];
      return {
        ref: item.ref, short: item.short, text: item.text,
        topicId: item.topicId, topicLabel: item.topicLabel, topicEmoji: item.topicEmoji,
        tags: item.tags, matchedTags: item.matchedTags, score: Math.round(item.score * 100) / 100
      };
    }

    var also = [];
    for (var m = 1; m < Math.min(3, pool.length); m++) also.push(pick(start + m));

    return {
      topics: selected.map(function (s) {
        return { id: s.topic.id, label: s.topic.label, emoji: s.topic.emoji, score: s.score, hits: s.hits };
      }),
      primary: pick(start),
      also: also,
      poolSize: pool.length,
      offset: start,
      matched: matched
    };
  }

  return { recommend: recommend, _norm: norm, _hitCount: hitCount, _hashStr: hashStr };
});
