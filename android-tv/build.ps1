$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
$area = Join-Path $env:LOCALAPPDATA 'QuillaAndroidBuild'
$stage = Join-Path $area ('build-' + [guid]::NewGuid())
$apk = Join-Path (Get-Location) 'android-tv/IPTV-Quilla-TV-1.0.3.apk'
foreach ($part in 'assets','classes','dex') { New-Item -ItemType Directory -Force "$stage/$part" | Out-Null }
@'
from pathlib import Path
import sys
from PIL import Image, ImageDraw
stage=Path(sys.argv[1])
root=Path('public')
assets=stage/'assets'
resources=stage/'res'/'drawable-nodpi'
resources.mkdir(parents=True,exist_ok=True)
for file in ('index.html','app.js','devices.js','styles.css','quilla.webp','icon-192.png','icon-512.png','apple-touch-icon.png','manifest.json'):
    text=root/file
    if file=='index.html':
        content=text.read_text(encoding='utf-8').replace('https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js','hls.min.js')
        (assets/file).write_text(content,encoding='utf-8')
    else:
        (assets/file).write_bytes(text.read_bytes())
p=assets/'app.js'
s=p.read_text(encoding='utf-8')
marker="    playStream(channel.streamUrl, title, { kind: 'live' });"
assert s.count(marker)==1
s=s.replace(marker, "    closePlayer();\n    location.href = 'quilla-play://live?source=' + encodeURIComponent(channel.streamUrl);")
s=s.replace("  function changeLiveChannel(direction) {", """  window.openNativeChannelGuide = () => {
    if (!liveChannel) return;
    openPlayerShell(liveChannel.name);
    const overlay = $('#player-overlay');
    overlay.classList.add('native-guide-only');
    showPlayerStatus(false);
    setQuickMenu(true, true);
  };
  function changeLiveChannel(direction) {""")
s=s.replace("    $('#player-overlay').hidden = true;", "    $('#player-overlay').classList.remove('native-guide-only');\n    $('#player-overlay').hidden = true;")
p.write_text(s.replace("if ('serviceWorker' in navigator)", "if ('serviceWorker' in navigator && location.hostname !== 'appassets.androidplatform.net')"),encoding='utf-8')
p=assets/'devices.js'
s=p.read_text(encoding='utf-8')
p.write_text(s.replace('const isTelevision = ', "const isTelevision = location.search === '?tv=1' || "),encoding='utf-8')
(stage/'QuillaActivity.java').write_text(Path('android-tv/QuillaActivity.java').read_text(encoding='utf-8-sig').replace('"/assets/index.html");','"/assets/index.html" + (getPackageManager().hasSystemFeature("android.software.leanback") ? "?tv=1" : ""));'),encoding='utf-8')
logo=Image.open(root/'icon-512.png').convert('RGBA')
logo.resize((192,192),Image.Resampling.LANCZOS).save(resources/'quilla_icon.png')
banner=Image.new('RGBA',(320,180),'#111728')
mark=Image.open(root/'quilla.webp').convert('RGBA')
mark.thumbnail((205,180),Image.Resampling.LANCZOS)
banner.alpha_composite(mark,((320-mark.width)//2,(180-mark.height)//2))
banner.convert('RGB').save(resources/'quilla_banner.png')

'@ | python -X utf8 - $stage
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$jar = Get-ChildItem "$area/sdk/platform-35_r02" -Recurse -Filter android.jar | Select-Object -First 1 -ExpandProperty FullName
$aapt = Get-ChildItem "$area/sdk/tools-verified","$area/sdk/build-tools_r35_windows" -Recurse -Filter aapt2.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
if (!$aapt -or !$jar) { throw 'Faltan Android Platform 35 o Build Tools 35.0.0' }
$bin = Split-Path $aapt
$jdk = 'C:/Program Files/Java/jdk-26.0.2'
$env:JAVA_HOME = $jdk
curl.exe -fsSL https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js -o "$stage/assets/hls.min.js"
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& "$jdk/bin/javac.exe" --release 8 -encoding UTF-8 -classpath $jar -d "$stage/classes" "$stage/QuillaActivity.java"
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& "$bin/d8.bat" --min-api 23 --lib $jar --output "$stage/dex" (Get-ChildItem "$stage/classes" -Recurse -Filter '*.class').FullName
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& $aapt compile --dir "$stage/res" -o "$stage/res.zip"
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& $aapt link -I $jar --manifest android-tv/AndroidManifest.xml -A "$stage/assets" -o "$stage/base.apk" "$stage/res.zip"
if ($LASTEXITCODE) { exit $LASTEXITCODE }
@'
import sys,zipfile
from pathlib import Path
p=Path(sys.argv[1])
with zipfile.ZipFile(p/'base.apk','a') as apk:
    apk.write(p/'dex/classes.dex','classes.dex')
'@ | python -X utf8 - $stage
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& "$bin/zipalign.exe" -f 4 "$stage/base.apk" "$stage/aligned.apk"
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$key = "$area/quilla-release.p12"
$secret = "$area/quilla-release-password.txt"
if (!(Test-Path $key)) {
 $env:QUILLA_KEY_PASS = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
 & "$jdk/bin/keytool.exe" -genkeypair -keystore $key -storetype PKCS12 -storepass:env QUILLA_KEY_PASS -alias quilla -keyalg RSA -keysize 3072 -validity 9125 -dname 'CN=IPTV Quilla'
 if ($LASTEXITCODE) { exit $LASTEXITCODE }
 [IO.File]::WriteAllText($secret,$env:QUILLA_KEY_PASS)
}
$env:QUILLA_KEY_PASS = [IO.File]::ReadAllText($secret)
try { & "$bin/apksigner.bat" sign --ks $key --ks-key-alias quilla --ks-pass env:QUILLA_KEY_PASS --out $apk "$stage/aligned.apk"; if ($LASTEXITCODE) { exit $LASTEXITCODE } } finally { Remove-Item Env:QUILLA_KEY_PASS -ErrorAction SilentlyContinue }
& "$bin/apksigner.bat" verify --verbose $apk
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& $aapt dump badging $apk | Select-String 'package:|launchable-activity|application-icon|leanback'
Get-FileHash -Algorithm SHA256 $apk
