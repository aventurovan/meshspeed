# Numer wersji musi być ten sam we wszystkich miejscach (aplikacja, strona, Android, iOS Debug i Release) — rozjazd psuje TestFlight
import re, json
bad = []
def ok(n, c, x=''):
    print(('OK  ' if c else 'ZLE ') + n, x)
    if not c: bad.append(n)
rd = lambda p: open(p, encoding='utf-8').read()
V = re.search(r"VERSION = '([^']+)'", rd('www/js/app.js')).group(1)
idx = rd('www/index.html')
ok('index.html: app.css?v', re.search(r'app\.css\?v=([0-9.]+)', idx).group(1) == V)
ok('index.html: app.js?v', re.search(r'app\.js\?v=([0-9.]+)', idx).group(1) == V)
ok('package.json', json.loads(rd('package.json'))['version'] == V)
g = rd('android/app/build.gradle')
ok('Android versionName', re.search(r'versionName "([^"]+)"', g).group(1) == V)
pb = rd('ios/App/App.xcodeproj/project.pbxproj')
mv, cv = re.findall(r'MARKETING_VERSION = ([^;]+);', pb), re.findall(r'CURRENT_PROJECT_VERSION = ([^;]+);', pb)
ok('iOS MARKETING_VERSION we wszystkich konfiguracjach', len(mv) >= 2 and set(mv) == {V}, mv)
ok('iOS numer buildu ten sam w Debug i Release', len(cv) >= 2 and len(set(cv)) == 1, cv)
ok('CHANGELOG ma wpis tej wersji', f'## {V}' in rd('CHANGELOG.md'))
if bad: print('ZLE razem:', bad)
