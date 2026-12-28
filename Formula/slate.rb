class Slate < Formula
  desc "Wall of every Claude Code thread, by your first and last message"
  homepage "https://github.com/tonmoyborah/slate"
  url "https://github.com/tonmoyborah/slate/releases/download/v1.3.0/Slate.zip"
  version "1.3.0"
  sha256 "27142acebaa682c53bccf73b2a4c18b7aef58b12a52714891a57171e3842b034"
  license "MIT"

  # A ready-made package, so nothing is compiled and Apple's developer tools are not needed.
  bottle do
    root_url "https://github.com/tonmoyborah/slate/releases/download/v1.3.0"
    sha256 cellar: :any_skip_relocation, all: "adfdd2a25bf76207e39cc8ed1199bb99014fd6311c633beafd51782dc7c065f4"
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
