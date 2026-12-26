class Slate < Formula
  desc "Wall of every Claude Code thread, by your first and last message"
  homepage "https://github.com/tonmoyborah/slate"
  url "https://github.com/tonmoyborah/slate/releases/download/v1.0.1/Slate.zip"
  version "1.0.1"
  sha256 "5568b52aee2314230c9057a78c0d2ad811a2f3b9abd09174677243c2d4cfa649"
  license "MIT"

  # A ready-made package, so nothing is compiled and Apple's developer tools are not needed.
  bottle do
    root_url "https://github.com/tonmoyborah/slate/releases/download/v1.0.1"
    sha256 cellar: :any_skip_relocation, all: "90c8cee114cf25e920c3c0527a327c559cc2e427a077a49c812e5f8928f2ec0d"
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
