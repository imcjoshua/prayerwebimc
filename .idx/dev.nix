{ pkgs, ... }: {
  # Which nixpkgs channel to use.
  channel = "stable-24.05"; # Updated to a more recent stable channel

  # Use https://search.nixos.org/packages to find packages
  packages = [
    pkgs.nodejs_20
  ];

  # IDX specific settings
  idx = {
    # Search for the extensions you want on https://open-vsx.org/ and use "publisher.id"
    extensions = [
      # "vscodevim.vim"
    ];

    # Workspace lifecycle hooks
    workspace = {
      # Runs when a workspace is first created
      onCreate = {
        # Example: install JS dependencies from npm
        npm-install = "npm install";
      };
      # Runs when the workspace is (re)started
      onStart = {
        # Example: start a background process
      };
    };

    # Preview configuration
    previews = {
      enable = true;
      previews = {
        web = {
          # Example: run a development server
          # lite-server uses browser-sync which supports the --port flag.
          command = ["npm" "start" "--" "--port" "$PORT"];
          manager = "web";
        };
      };
    };
  };
}
