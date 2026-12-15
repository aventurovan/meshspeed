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
| iPhone | TestFlight — w przygotowaniu (link pojawi się tutaj) |
| Przeglądarka | [meshcoresouth.pl/meshspeed](https://meshcoresouth.pl/meshspeed/) — Chrome/Edge z Web Bluetooth (komputer, Android) |

Potrzebne radio z firmware MeshCore **companion (Bluetooth)**, np. Heltec V3/V4, RAK4631, T-Echo, ThinkNode, XIAO.

**Aktualna wersja: 0.59.0** · instrukcja z ekranami aplikacji: [meshcoresouth.pl/meshspeed-instrukcja.php](https://meshcoresouth.pl/meshspeed-instrukcja.php)

## Co potrafi

Aplikacja ma pięć zakładek: **Pulpit**, **Czaty**, **Węzły**, **Narzędzia** i **Mapper**.

Kto chce tylko rozmawiać, może włączyć **tryb prosty** (Ustawienia → Tryb aplikacji albo wybór przy pierwszym uruchomieniu):
zostają zakładki **Kontakty**, **Czaty** i **Ustawienia**. Zakładki Pulpit, Narzędzia i Mapper można też wyłączać osobno.

### Pulpit
- Widżety do ułożenia po swojemu (tryb „Dostosuj”) i skróty do najczęstszych czynności.
- Pierścienie stanu radia — dotknięcie otwiera stronę **„O radiu”**.
- Kafelki: Radio i dzień (płytka, firmware, wschód i zachód słońca), Bateria (procent wg kalibracji radia — domyślnie jak w MeshCore: 3,0–4,2 V),
  Połączenie, Radio, GPS, Węzły, Czaty i Akcje (Advert, Discovery, Moje RPT, Lokalizacja — z bieżącym stanem).

### Czaty
- Kanały (Public, kanały #hashtag i prywatne), wiadomości prywatne i roomy — historia zapisana tylko na telefonie.
- Potwierdzenia doręczenia, reakcje, przekazywanie dalej, blokowanie nadawców, wyciszanie rozmów.
- **Przytrzymaj wiadomość** → reakcje, szczegóły odbioru (hopy, SNR, hash ścieżki, ile razy odebrano, czasy wysłania
  i dotarcia), trasa na mapie, Wspomnij, Napisz prywatnie, Kopiuj, Przekaż dalej, Kopiuj trasę odwrotną, Zablokuj nadawcę.
- Wiadomości prywatne: liczba prób do ustawienia (1–5, domyślnie 3), ostatnia próba floodem, licznik prób,
  „Anuluj” i „Wyślij ponownie”. Kanały: opcjonalne jedno ponowienie, gdy żaden repeater nie powtórzył wiadomości.
- Archiwum rozmów: przytrzymaj rozmowę → „Przenieś do archiwum”. Zarchiwizowana rozmowa nie wysyła powiadomień,
  ale wiadomości dalej się zapisują.
- Dźwięk i wibracja przy nowej wiadomości w niewyciszonej rozmowie (Ustawienia → Czaty).
- Pod wiadomością (do włączenia): liczba hopów, trasa, ile razy odebrano, SNR; trasa na mapie.
- „Napisz prywatnie” z wiadomości na kanale — dodanie kontaktu z advertu, prośba o advert i czekanie na niego.
- Podpowiedzi `@nick`, szybkie wiadomości (szablony) i wstawianie pozycji.
- Po dłuższej przerwie rozmowa otwiera się na najstarszej nieprzeczytanej wiadomości.
- Kanały w radiu: dodawanie (#hashtag lub prywatny klucz), usuwanie, wykrywanie duplikatów.
- Konfiguracja z kodu QR (kanały i preset sieci) oraz linki `meshcore://` do kanałów i kontaktów, zgodne
  z oficjalną aplikacją.

### Węzły
- Kontakty z radia i węzły usłyszane z advertów jako karty: pełna nazwa, typ, kod, trasa, SNR, czas ostatniego advertu.
- Dotknięcie karty: repeater otwiera ekran repeatera, kontakt i room — rozmowę. Pod „⋯”: Trace / Napisz / Wejdź,
  ulubione, **Znajdź trasę** (trasa tam i z powrotem z nazwami repeaterów, zapis w radiu, podgląd na mapie),
  telemetria (także przysłana przez kontakt samoczynnie), udostępnianie, usunięcie.
- Automatyczne dodawanie i porządkowanie kontaktów; ciemna mapa węzłów z bazą repeaterów MeshCore Południe.

### Narzędzia
**Sieć na żywo**
- **Discovery** (repeatery w zasięgu), **widmo szumu**.
- **Trace** — do 32 repeaterów, wklejanie trasy kodami, czas pakietu w ms, odległości w km i mapa odcinków z SNR.
- **Obserwator** — pakiety usłyszane przez Twoje radio na żywo na mapie. Animacja jak na mapie live MeshCore
  Południe: kometa biegnie trasą skok po skoku, przebyty skok się rozświetla, często używane skoki mają poświatę.
  Filtr typów (adverty, kanały, prywatne, inne), pauza, szczegóły wybranego pakietu; zwinięty panel pokazuje
  trzy ostatnie pakiety.

**Moje urządzenia**
- **Moje repeatery** — patrz niżej.
- **Konsola radia** — polecenia tekstowe do połączonego radia (firmware 1.18+).
- **Kopia konfiguracji** — zapis do pliku (kanały z kluczami, kontakty, parametry radia, region, ustawienia
  aplikacji) i przywracanie z pliku albo wklejonej treści, z ekranem potwierdzenia zmian.
  Opcjonalnie: **nazwa radia** i **klucz prywatny (tożsamość)** — do przeniesienia się na inne radio; obie pozycje
  są domyślnie wyłączone, klucz wymaga potwierdzenia i firmware, które go wydaje. Stare radio trzeba potem wyłączyć
  albo nadać mu nowy klucz.
- **Zrzut danych z trackera** SF6 Mapper.

**Zasięg i teren** (model samej rzeźby terenu, bez zabudowy i lasu)
- **LOS do repeatera** — profil terenu i strefa Fresnela z dowolnego punktu.
- **Zasięg LOS** — łączny zasięg 1–10 anten (repeatery albo dowolne punkty, także ze współrzędnych) z wkładem
  każdej, albo **Wspólny LOS**: część wspólna zasięgów, repeatery wykluczone, tryb „min. N z M”, zawężenie
  ramką, zapis zestawów. Wysokości anten zapamiętywane w telefonie.
- **Sprawdź zasięg** — companion z anteną 2 m w wybranym miejscu: najbliższe możliwe repeatery z rzeźby terenu
  (ocena, km, tłumienie), pomiary mappera z okolicy osobno, propozycja miejsca na repeater bez czystej LOS.
- **Nowy repeater** — co widać z planowanego miejsca, ocena łączy do istniejących repeaterów, ile zmierzonych
  miejsc obejmie; **punkty pośrednie**, gdy miejsce nie widzi sieci.

### Moje repeatery
- Zapisane hasła (bezpieczny magazyn telefonu), status, telemetria, CLI, odczyt raz na dobę albo na żądanie.
  Po zalogowaniu widać rolę: Admin, Tylko odczyt (hasło tylko do odczytu, MeshCore 1.19), Odczyt i zapis albo Gość.
- **Bateria repeatera:** dotknij kafelka „Bateria” — typ ogniwa (MeshCore / Li-ion / LiFePO4) i próg alarmu niskiej
  baterii, osobno dla każdego repeatera.
- **Sąsiedzi:** lista albo mapa (linie do sąsiadów w kolorze SNR); jako administrator **Wykryj sąsiadów** (z przyciskiem **Zakończ teraz**, gdy nie chcesz czekać 60 s)
  (zapytanie 0-hop, lista odświeża się sama przez 60 s, nowi oznaczeni), usuwanie jednego albo wszystkich.
- **Obserwuj baterię i temperaturę** (MeshCore 1.19): repeater sam wysyła odczyt przy zmianie (subskrypcja telemetrii, odnawiana co godzinę), opcjonalny alarm słabej baterii.
- Jako administrator: **Ustawienia** — wszystkie ustawienia repeatera przez sieć (nazwa, lokalizacja, radio, moc,
  przekazywanie, adverty z lokalizacją w advercie (1.19), hasła z hasłem tylko do odczytu (1.19), regiony, zasilanie i GPS, odbiornik, tymczasowe radio, klucz prywatny), czytane
  sekcjami i zapamiętane w telefonie; zegar i wersja firmware w statusie; synchronizacja zegara (ręczna albo
  automatyczna) i „Cofnij zegar”, gdy zegar repeatera jest w przyszłości (clkreboot + ponowne logowanie).
- **Aktualizacja firmware przez Bluetooth** (funkcja testowa — Ustawienia → O aplikacji → „Funkcje testowe”):
  płytki nRF52 z bootloaderem **OTAFIX**; kopia ustawień, pobranie firmware SF6, wysyłanie z postępem, wznowienie
  po przerwaniu, sprawdzenie wersji po restarcie. Bez OTAFIX aktualizacja jest zablokowana.
- **Wgraj firmware (USB)** (funkcja testowa, tylko Android, kabel OTG): wybór płytki z listy flashera, pobranie
  firmware repeatera SF6 na telefon (potem działa bez internetu), wgranie przez port szeregowy — nRF52 i ESP32,
  z opcją kasowania całej pamięci; dla RP2040 i STM32 zapis pliku z instrukcją.
- **Bootloader OTAFIX (Bluetooth)** (funkcja testowa): wgranie OTAFIX do płytki nRF52 w trybie aktualizacji,
  z ręcznym wyborem płytki i potwierdzeniami; potem firmware SF6 przez Bluetooth albo USB. Bootloader od innej
  płytki może ją trwale unieruchomić — trzeba wiedzieć, jaka to płytka.

### Mapper SF6
Wbudowany mapper zasięgu — następca aplikacji [Mapper SF6](https://meshcoresouth.pl/mapper/), ta sama baza pomiarów.
Włącza się tylko przy presecie SF6.

- **Mapowanie:** pingi z pozycją z GPS telefonu albo radia, odstęp 20–120 s, pauza na postoju, limit błędu GPS,
  profil pomiaru (antena, sposób), kolejka offline, dźwięk przy odpowiedzi, praca przy zgaszonym ekranie (Android),
  lista wykluczonych repeaterów (CAR RPT).
- **Mapa:** kratki pomiarów (kolor = najlepszy sygnał, szara = brak odpowiedzi) z suwakiem wielkości; kolor według
  SNR odbioru, SNR u repeatera albo RSSI; filtry (repeater z obrysem zasięgu, profil, okres); podkład ciemny, jasny
  albo standardowy; warstwy: repeatery, nazwy, pomiary, linie i obrysy, mapa cieplna, repeatery SF8.
- **Okno LIVE i pasek mapowania:** ostatnie pingi z odpowiedziami, stan BT / GPS / ekranu / serwera, odliczanie
  do pingu, Start / STOP.
- **Karta kratki i karta repeatera** (dotknij na mapie): kto i kiedy mierzył, repeatery w kratce, zasięg
  maksymalny i praktyczny, „Pokaż tylko ten repeater”, profil terenu, Trace.
- **Log:** dziennik sesji z filtrami.
- **Statystyki:** baza pomiarów, „Twoje pomiary” i Twoje sesje mapowania na mapie, rankingi repeaterów, zdrowie
  repeatera (SNR w czasie), top mapujący. **Statystyki RPT:** zasięg, bilans łącza, SNR a odległość, aktywność
  z 30 dni, sąsiedzi, najlepsze miejsca.
- Pomiary zostają w pamięci telefonu — mapa i statystyki działają też bez sieci na ostatnio pobranych danych.

Moderacja pomiarów i Planer zostają na stronie Mappera.

### Radio
- **„O radiu”:** bateria, stan na żywo (szum, pakiety na minutę, zajętość eteru, czas pracy, odebrane / wysłane),
  szybkie akcje, parametry, zegar radia porównany z telefonem.
- Nazwa, preset SF6 i parametry radia, moc, strojenie, lokalizacja i telemetria, PIN Bluetooth, strefa czasowa,
  **region** (zasięg floodu), restart, reset.
- **Kalibracja baterii** (Ustawienia): procent z napięcia wg krzywej MeshCore (liniowo 3,0–4,2 V), Li-ion, LiFePO4
  albo własnej tabeli 100/80/60/40/20/0 % → V; osobno dla każdego radia, z wykresem i „Wpisz obecne”.
- Połączenie przez Bluetooth albo WiFi (firmware MeshCore 1.18+, płytki z WiFi); ustawienia WiFi radia z aplikacji.
- **Dziennik połączenia** (Połączenia → Dziennik): łączenie, rozłączenia, pobieranie wiadomości z radia.
- Ostrzeżenie, gdy z tym samym radiem rozmawia druga aplikacja.

### Wygląd i system
- Wygląd „szkło”; tło do wyboru: Grafit, Morski albo z telefonu (zdjęcie, na Androidzie także tapeta).
- Android: widżety na ekranie głównym, stałe powiadomienie z przyciskami (Discovery, advert, rozłącz),
  kafelki szybkich ustawień, skróty z ikony, odpowiedź z powiadomienia, Android Auto.
- iPhone: karta na ekranie blokady i w Dynamic Island, widżety ekranu głównego i blokady, powiadomienia
  z „Odpowiedz” i „Przeczytane”, licznik nieprzeczytanych na ikonie.

## Prywatność

- Historia wiadomości, kontakty i ustawienia zostają na telefonie. Aplikacja nie ma konta ani analityki.
- Z internetem łączy się tylko po: kafelki mapy (OpenStreetMap), model terenu dla narzędzi LOS, listę repeaterów
  MeshCore Południe i repeaterów SF8, pomiary z bazy Mappera SF6, sprawdzenie nowej wersji APK, firmware
  z flashera meshcoresouth.pl (tylko w funkcjach testowych: aktualizacja repeatera, wgrywanie przez USB, OTAFIX) oraz — gdy włączysz mapper — wysyłkę pingów
  do bazy Mappera SF6 (kod węzła, pozycja, wynik pingu, profil pomiaru).
- Hasła repeaterów są w bezpiecznym magazynie systemu (Keychain / Keystore).
- Android: historia rozmów i ustawienia aplikacji wchodzą do kopii zapasowej telefonu (kopia Google, jeśli masz ją
  włączoną) — dzięki temu wracają po zmianie telefonu. Hasła z bezpiecznego magazynu do kopii nie trafiają.
- Linki `meshspeed://` z zewnątrz (strona WWW, inna aplikacja) mogą tylko otworzyć ekran; wysłanie advertu, start
  mapowania i rozłączenie radia z linku wymagają potwierdzenia.
- Kopia konfiguracji zapisana do pliku zawiera klucze kanałów — traktuj ją jak hasło.

## Historia zmian

Pełna lista zmian: [CHANGELOG.md](CHANGELOG.md). Opis wszystkich ekranów: [instrukcja na stronie](https://meshcoresouth.pl/meshspeed-instrukcja.php).

---

## Dla programistów

Capacitor 8, czysty JavaScript bez frameworka i bez kroku budowania. Kod natywny tylko tam, gdzie trzeba:
Android (Android Auto, powiadomienia, praca w tle, widżety, kafelki), iOS (karta Live Activity, widżety)
i wspólna wtyczka aktualizacji firmware (Nordic DFU).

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
  js/ui-rptfw.js     aktualizacja firmware repeatera przez Bluetooth (funkcja testowa)
  js/dfu.js          manifest flashera, paczka DFU, skanowanie i start wtyczki MeshDfu
  js/ui-fwusb.js     Wgraj firmware (USB): wybór płytki, pobranie na telefon, wgrywanie nRF52 / ESP32 (funkcja testowa)
  js/ui-otafix.js    Bootloader OTAFIX przez Bluetooth (funkcja testowa)
  js/usbserial.js    port szeregowy USB w kształcie Web Serial (wtyczka MeshUsb, Android)
  js/nrf-dfu.js      serial DFU bootloadera Adafruit — kopia z flashera meshcoresouth.pl
  js/mapper.js       Mapper SF6: pingi, konto (podpis), kolejka, GPS, pauza, CAR RPT, dziennik
  js/mapdata.js      Mapper: pomiary z serwera, pamięć w telefonie (IndexedDB), filtry, siatka kratek, kolory
  js/ui-mapper.js    ekran Mapper: mapa, warstwy, legenda, karty kratki i repeatera, okno LIVE, pasek mapowania
  js/ui-mapcfg.js    ustawienia mappera (Mapowanie, Mapa, Konto, Instrukcja) i dziennik
  js/ui-mapstat.js   Statystyki i Statystyki RPT
  js/maploc.js       przycisk „moja pozycja” na mapach
  js/ui-nodes.js     Węzły (karty, mapa), okno kontaktu, Znajdź trasę, ustawienia auto-dodawania
  js/los.js          silnik LOS: teren Terrarium, profil, Fresnel, promienie widoczności
  js/los2.js         obliczenia narzędzi: Co tu słychać?, Nowy repeater, punkty pośrednie, Zasięg / Wspólny LOS
  js/ui-los.js       narzędzie LOS do repeatera, wspólne mapy i panele narzędzi
  js/ui-lostools.js  narzędzia Co tu słychać?, Nowy repeater, Zasięg LOS
  js/ui-obserwator.js Obserwator: pakiety na żywo na mapie
  js/dash.js         pulpit z widżetami (katalog, układ, tryb Dostosuj, odczyt repeaterów raz na dobę)
  js/widgets.js      dane dla widżetów systemowych
  js/tracker.js      zrzut danych z trackera SF6 Mapper (protokół 0xA0–0xA7)
  js/ui-tracker.js   ekran Zrzut danych z trackera
  js/ui-radio.js     ekran Nazwa i radio (preset SF6, parametry, strojenie, okno SF8)
  js/ui-radioext.js  lokalizacja i telemetria, połączenie i bezpieczeństwo, informacje o radiu
  js/ui-oradiu.js    strona „O radiu”
  js/ui-radiomore.js region, konsola radia, kopia konfiguracji
  js/ui-wifi.js      połączenie z radiem przez WiFi i ustawienia WiFi radia
  js/ui-pair.js      podpowiedź „sparuj ponownie” przy problemach z parowaniem Bluetooth
  js/ui-setup.js     konfiguracja z linku / kodu QR, linki meshcore://, udostępnianie
  js/ui-wyglad.js    Ustawienia → Wygląd (tło)
  js/signal.js       dźwięk i wibracja przy wiadomości
  js/update.js       sprawdzanie nowej wersji APK (Android)
  js/car.js          Android: stan dla Android Auto, powiadomienia o wiadomościach, praca w tle (wtyczka MeshCar)
  js/ui-kanaly.js    ekran Kanały w radiu (lista, duplikaty, dodawanie, usuwanie)
  js/app.js          ekrany i nawigacja
  vendor/            Capacitor i wtyczka Bluetooth (kopie z node_modules), esptool-js, programy kasujące nRF52
  fonts/             IBM Plex Sans/Mono (licencja OFL w OFL-IBM-Plex.txt)
android/, ios/       projekty platform
plugins/meshspeed-dfu  wtyczka natywna MeshDfu (Nordic DFU: iOS Swift, Android Java)
plugins/meshspeed-usb  wtyczka natywna MeshUsb (port szeregowy USB, tylko Android)
tests/               atrapa radia i testy w Playwright (nie trafiają do aplikacji)
.github/workflows/   budowanie APK, IPA i jednorazowe utworzenie klucza
```

### Budowanie

Wszystko buduje GitHub Actions (`.github/workflows/`):

- **„Zbuduj APK”** — podpisany APK (sekrety `MS_KEYSTORE_BASE64`, `MS_KEYSTORE_PASSWORD`, `MS_KEY_ALIAS`,
  `MS_KEY_PASSWORD`), wgrywany na hosting. Pole „wyslij” odznaczone = sama kompilacja, bez publikacji.
- **„Zbuduj IPA (iOS)”** — niepodpisany IPA (Xcode 26, iOS 26 SDK — wymagany przez App Store / TestFlight) z rozszerzeniem widżetów (`ios/native/`, dodawane skryptem
  `ios/native/add_widget.rb`); do podpisania własnym certyfikatem.
- **„FTP”** — wersja WWW na `meshcoresouth.pl/meshspeed/`.
- **„Zrzuty do instrukcji”** — ekrany aplikacji (atrapa radia z `tests/mock-ble.js`)
  do [instrukcji na stronie](https://meshcoresouth.pl/meshspeed-instrukcja.php); uruchamia się sam po zmianie
  `CHANGELOG.md` albo `README.md`, można też ręcznie. Skrypt: `scripts/meshspeed_zrzuty.py` w repo meshcore-sf6-firmware.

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
