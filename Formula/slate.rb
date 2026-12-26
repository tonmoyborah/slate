class Slate < Formula
  desc "Wall of every Claude Code thread, by your first and last message"
  homepage "https://github.com/tonmoyborah/slate"
  url "https://github.com/tonmoyborah/slate/releases/download/v1.1.0/Slate.zip"
  version "1.1.0"
  sha256 "956ecf0cf8badc5463f6401ca72435859f079da07eaa29d1d8e5ad0514a02457"
  license "MIT"

  # A ready-made package, so nothing is compiled and Apple's developer tools are not needed.
  bottle do
    root_url "https://github.com/tonmoyborah/slate/releases/download/v1.1.0"
    sha256 cellar: :any_skip_relocation, all: "04f19eef0238ae0752aa43b12225a9750ace59b52d17bdf3e842a6329ad1327f"
  end

  depends_on macos: :sonoma

  def install
    # The zip holds one item, Slate.app, and Homebrew starts inside it.
    (prefix/"Slate.app").install "Contents"
    (bin/"slate").write <<~SH
      #!/bin/bash
      exec open "$(dirname "$(readlink -f "$0")")/../Slate.app"
    SH
  end

  def caveats
    <<~TEXT
      Run `slate` to open it. To keep it with your other apps:
        mkdir -p ~/Applications && ln -sfn #{opt_prefix}/Slate.app ~/Applications/Slate.app
    TEXT
  end

  test do
    assert_path_exists prefix/"Slate.app/Contents/MacOS/Slate"
    system "codesign", "--verify", prefix/"Slate.app"
  end
end
