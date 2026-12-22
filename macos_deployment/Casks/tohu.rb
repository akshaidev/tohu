cask "tohu" do
  version "0.1.0"
  sha256 "REPLACE_WITH_RELEASE_SHA256"

  url "https://github.com/OWNER/tohu/releases/download/v#{version}/Tohu_#{version}_aarch64.dmg"
  name "Tohu"
  desc "Native macOS workspace for Newton School students"
  homepage "https://github.com/OWNER/tohu"

  depends_on arch: :arm64
  depends_on macos: ">= :ventura"

  app "Tohu.app"

  postflight do
    system_command "/usr/bin/xattr",
                   args: ["-cr", "#{appdir}/Tohu.app"],
                   sudo: false
  end

  zap trash: [
    "~/Library/Application Support/com.tohu.app",
    "~/Library/Caches/com.tohu.app",
    "~/Library/WebKit/com.tohu.app",
  ]
end
