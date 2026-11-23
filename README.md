# MeshSpeed

**MeshSpeed** to aplikacja companion dla sieci [MeshCore](https://github.com/meshcore-dev/MeshCore) na Androida
i iPhone'a, z polskim interfejsem. Łączy się z radiem MeshCore (firmware *companion BLE*) przez Bluetooth albo WiFi i daje
czat, mapę węzłów, narzędzia do sprawdzania zasięgu, zarządzanie repeaterami oraz wbudowany mapper zasięgu
sieci **MeshCore Południe** (preset SF6).

Działa z każdą siecią MeshCore — mapper włącza się tylko przy presecie SF6.

## Pobierz

| Platforma | Gdzie |
|---|---|
| Android | APK: [meshcoresouth.pl/meshspeed/apk](https://meshcoresouth.pl/meshspeed/apk/) — aplikacja sama informuje o nowej wersji |
| iPhone | TestFlight — link publiczny zostanie dodany tutaj |
| Przeglądarka | [meshcoresouth.pl/meshspeed](https://meshcoresouth.pl/meshspeed/) — Chrome/Edge z Web Bluetooth (komputer, Android) |

Potrzebne radio z firmware MeshCore **companion (Bluetooth)**, np. Heltec V3/V4, RAK4631, T-Echo, ThinkNode, XIAO.

## Co potrafi

**Czat**
- Kanały (Public, kanały #hashtag i prywatne), wiadomości prywatne i roomy — historia zapisana tylko na telefonie.
- Potwierdzenia doręczenia, ponowna wysyłka, reakcje, przekazywanie dalej, blokowanie nadawców, wyciszanie kanałów.
- Pod wiadomością (do włączenia): liczba hopów, trasa, ile razy odebrano, SNR; trasa na mapie.
- „Napisz prywatnie” z wiadomości na kanale — dodanie kontaktu z advertu, prośba o advert i czekanie na niego.
- Podpowiedzi `@nick` z rozmowy, kontaktów i advertów; szybkie wiadomości (szablony) i wstawianie pozycji.
- Po dłuższej przerwie rozmowa otwiera się na najstarszej nieprzeczytanej wiadomości.
- Zarządzanie kanałami w radiu: dodawanie (#hashtag lub prywatny klucz), usuwanie, wykrywanie duplikatów.
- Konfiguracja z kodu QR (kanały i preset sieci) oraz linki `meshcore://` do kanałów i kontaktów, zgodne z oficjalną aplikacją.

**Węzły i mapa**
- Kontakty z radia i węzły usłyszane z advertów, ulubione, automatyczne dodawanie i porządkowanie kontaktów.
- Ciemna mapa węzłów z bazą repeaterów MeshCore Południe.

**Narzędzia**
- Discovery (repeatery w zasięgu), Trace, widmo szumu.
- LOS do repeatera i zasięg z dowolnego punktu (model terenu, strefa Fresnela).
- Zrzut danych z trackera SF6 Mapper.

**Repeatery**
- „Moje repeatery” z zapisanymi hasłami (bezpieczny magazyn telefonu): status, telemetria, sąsiedzi, CLI,
  odczyt raz na dobę albo na żądanie.

**Mapper SF6**
- Pingi z pozycją z GPS telefonu albo radia, interwał zależny od prędkości, kolejka offline, kratki zasięgu na mapie.
- Dane trafiają do tej samej bazy co [Mapper SF6](https://meshcoresouth.pl/mapper/).

**Radio**
- Nazwa, preset SF6 i parametry radia, moc, strojenie, lokalizacja i telemetria, PIN Bluetooth, restart, reset.
- Połączenie przez Bluetooth albo WiFi (firmware MeshCore 1.18+, płytki z WiFi); ustawienia WiFi radia z aplikacji.

**Pulpit i system**
- Pulpit z widżetami do ułożenia po swojemu.
- Android: widżety na ekranie głównym, stałe powiadomienie z przyciskami (Discovery, advert, rozłącz),
  kafelki szybkich ustawień, skróty z ikony, odpowiedź z powiadomienia, Android Auto.
- iPhone: karta na ekranie blokady i w Dynamic Island, widżety ekranu głównego i blokady, powiadomienia.

## Prywatność

- Historia wiadomości, kontakty i ustawienia zostają na telefonie. Aplikacja nie ma konta ani analityki.
- Z internetem łączy się tylko po: kafelki mapy (OpenStreetMap), model terenu dla LOS, listę repeaterów
  MeshCore Południe, sprawdzenie nowej wersji APK oraz — gdy włączysz mapper — wysyłkę pingów do bazy Mappera SF6
  (kod węzła, pozycja, wynik pingu).
- Hasła repeaterów są w bezpiecznym magazynie systemu (Keychain / Keystore).

## Historia zmian

Pełna lista zmian: [CHANGELOG.md](CHANGELOG.md).

---

## Dla programistów

Capacitor 8, czysty JavaScript bez frameworka i bez kroku budowania. Kod natywny tylko tam, gdzie trzeba:
Android (Android Auto, powiadomienia, praca w tle, widżety, kafelki) i iOS (karta Live Activity, widżety).

### Struktura

```
www/                 aplikacja (HTML/CSS/JS bez frameworka i bez budowania)
  index.html         ekrany
  css/app.css        wygląd wg makiety
  js/util.js         drobne narzędzia (formaty po polsku, bateria, odległość)
  js/protocol.js     ramki companiona MeshCore (wg firmware MyMesh.cpp)
  js/ble.js          Bluetooth: wtyczka natywna w aplikacji, Web Bluetooth w Chrome
  js/radio.js        sesja z radiem: powitanie, odczyty, kontakty, log odbioru
  js/db.js           historia wiadomości na telefonie (IndexedDB)
  js/chat.js         czat: kanały, odbiór, wysyłka z potwierdzeniem, trasa z logu odbioru
  js/ui-chat.js      ekrany Czaty, Rozmowa, Węzły, Ustawienia → Czaty
  js/ui-extra.js     opcje wiadomości, szybkie wiadomości, trasa na mapie, roomy
  js/tools.js        Discovery i Trace (ramki radia)
  js/ui-tools.js     ekrany Narzędzia, Discovery, Trace, Widmo
  js/secrets.js      hasła w bezpiecznym magazynie (wtyczka capacitor-secure-storage-plugin)
  js/repeater.js     repeatery: logowanie, status, telemetria (Cayenne LPP), sąsiedzi, CLI
  js/ui-repeater.js  ekrany Moje repeatery i szczegóły repeatera
  js/mapper.js       Mapper SF6: pingi, konto (podpis), kolejka, GPS, auto-pauza
  js/ui-mapper.js    ekran Mapper
  js/ui-nodes.js     Węzły (zapisane / usłyszane / mapa) i ustawienia auto-dodawania
  js/los.js          LOS i zasięg: teren Terrarium, profil, Fresnel, promienie widoczności
  js/ui-los.js       narzędzia LOS do repeatera i Zasięg LOS
  js/dash.js         pulpit z widżetami (katalog, układ, tryb Dostosuj, odczyt repeaterów raz na dobę)
  js/tracker.js      zrzut danych z trackera SF6 Mapper (protokół 0xA0–0xA7)
  js/ui-tracker.js   ekran Zrzut danych z trackera
  js/ui-radio.js     ekran Nazwa i radio (preset SF6, parametry, strojenie, okno SF8)
  js/ui-radioext.js  lokalizacja i telemetria, połączenie i bezpieczeństwo, informacje o radiu
  js/update.js       sprawdzanie nowej wersji APK (Android)
  js/car.js          Android: stan dla Android Auto, powiadomienia o wiadomościach, praca w tle (wtyczka MeshCar)
  js/ui-kanaly.js    ekran Kanały w radiu (lista, duplikaty, dodawanie, usuwanie)
  js/app.js          ekrany i nawigacja
  vendor/            Capacitor i wtyczka Bluetooth (kopie z node_modules)
  fonts/             IBM Plex Sans/Mono (licencja OFL w OFL-IBM-Plex.txt)
android/, ios/       projekty platform
tests/               atrapa radia i test w Playwright (nie trafia do aplikacji)
.github/workflows/   budowanie APK, IPA i jednorazowe utworzenie klucza
```

### Budowanie

Wszystko buduje GitHub Actions (`.github/workflows/`):

- **„Zbuduj APK”** — podpisany APK (sekrety `MS_KEYSTORE_BASE64`, `MS_KEYSTORE_PASSWORD`, `MS_KEY_ALIAS`,
  `MS_KEY_PASSWORD`), wgrywany na hosting.
- **„Zbuduj IPA (iOS)”** — niepodpisany IPA z rozszerzeniem widżetów (`ios/native/`, dodawane skryptem
  `ios/native/add_widget.rb`); do podpisania własnym certyfikatem.
- **„FTP”** — wersja WWW na `meshcoresouth.pl/meshspeed/`.

Numer wersji: `android/app/build.gradle` (versionCode, versionName), `package.json`,
`ios/App/App.xcodeproj/project.pbxproj` (`MARKETING_VERSION`, `CURRENT_PROJECT_VERSION`), `www/js/app.js` (`VERSION`)
i `?v=` w `www/index.html`.

### Własna kopia

1. Wgraj całą zawartość paczki do nowego repozytorium na GitHubie (Add file → Upload files).
2. Utwórz własny klucz podpisu Androida (`keytool -genkeypair -keystore meshspeed.jks -alias ms -keyalg RSA -validity 10000`)
   i dodaj sekrety w Settings → Secrets and variables → Actions: `MS_KEYSTORE_BASE64` (plik klucza w base64),
   `MS_KEYSTORE_PASSWORD`, `MS_KEY_ALIAS`, `MS_KEY_PASSWORD`. Klucz zachowaj — bez niego nie wydasz aktualizacji.
3. Do wysyłki na hosting: sekrety `FTP_HOST`, `FTP_USER`, `FTP_PASSWORD`, `FTP_DIR`.
4. Na hostingu utwórz katalog `meshspeed/apk/` i wgraj do niego `index.php` oraz `.htaccess` (paczka „strona”).

### Testy

`tests/` zawiera atrapę radia (`mock-ble.js`) i testy Playwright (`python3 tests/test_*.py`) uruchamiające stronę
z `www/` na lokalnym serwerze. W Chrome na komputerze aplikację można też otworzyć z prawdziwym radiem przez Web Bluetooth.

## Podziękowania

- [MeshCore](https://github.com/meshcore-dev/MeshCore) — firmware i protokół companion.
- Sieć **MeshCore Południe** — [meshcoresouth.pl](https://meshcoresouth.pl).
- Czcionki IBM Plex (licencja OFL), mapa © współtwórcy OpenStreetMap, teren: Terrarium (Mapzen / AWS Open Data).
