class Slate < Formula
  desc "Wall of every Claude Code thread, by your first and last message"
  homepage "https://github.com/tonmoyborah/slate"
  url "https://github.com/tonmoyborah/slate/releases/download/v1.2.0/Slate.zip"
  version "1.2.0"
  sha256 "4116083f270ce3a6391623b728e37ace7ccad2889bb06d240b9736adb267b3cf"
  license "MIT"

  # A ready-made package, so nothing is compiled and Apple's developer tools are not needed.
  bottle do
    root_url "https://github.com/tonmoyborah/slate/releases/download/v1.2.0"
    sha256 cellar: :any_skip_relocation, all: "5de1bde13b892824341cf6111590bf57e5dcd0d7b83b3f9b84e2b240d2ed3157"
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
