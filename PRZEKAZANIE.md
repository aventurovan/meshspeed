# MeshSpeed — przekazanie projektu do nowego czatu

> **Uwaga: dokument historyczny** (stan z wersji 0.2–0.7 i notatka o aktualizacji firmware z 0.38). Aktualny opis aplikacji,
> budowania i struktury plików jest w `README.md`, a historia zmian w `CHANGELOG.md`.

> Wgraj zip i napisz: „Kontynuujemy projekt MeshSpeed — przeczytaj PRZEKAZANIE.md i rozpakuj paczkę”.

## 1. Co to jest

Aplikacja companion MeshCore (Android + iOS, Capacitor 8, czysty JavaScript): czat, narzędzia sieci, zarządzanie
repeaterami, wbudowany mapper SF6. Osobny projekt od Mappera SF6 (który zostaje bez zmian).
Makieta wszystkich ekranów: artefakt „MeshSpeed – makieta” (strona „Ekrany finalne”).

## 2. Ustalenia

- Nazwa **MeshSpeed**, identyfikator `pl.meshcoresouth.meshspeed`, interfejs **tylko po polsku**.
- Działa z **każdą siecią MeshCore**; **mapper tylko przy presecie SF6** i zapisuje do **tej samej bazy co Mapper SF6**
  (`meshcoresouth.pl/mapper/api.php`, konto = klucz publiczny radia, podpis wyzwania).
- Nazwy i pozycje repeaterów **z kontaktów radia** (w mapperze nazwy daje serwer Mappera SF6).
- Historia wiadomości **tylko na telefonie**.
- Dystrybucja jak Mapper: APK z `meshcoresouth.pl/meshspeed/apk/`, iOS przez TestFlight. Nowe repo prywatne.
- Połączenie **tylko Bluetooth** (bez Wi-Fi/TCP).
- Wybrane dodatki: **Moje repeatery z zapisanymi hasłami**, **Szybkie wiadomości**. Bez SOS, bez strażnika presetu,
  bez trybu demo, bez CarPlay/Siri, bez tłumacza.
- Wygląd: ciemna zieleń `#111A16`, karty `#1C2823`, akcent pomarańczowy `#FF9F43`, IBM Plex Sans/Mono, zaokrąglone karty.
  Ma się wyraźnie różnić od aplikacji CAIRN (bierzemy funkcje, nie wygląd).
- Pulpit: nagłówek (nazwa węzła + znacznik GPS), 3 wskaźniki okrągłe (Bateria, Kontakty z X miejsc, Węzły w zasięgu teraz),
  6 skrótów (Discovery, Advert, Trace, Widmo, Szybkie, Repeatery), Rozmowy (3 ostatnie), Ostatnio usłyszany advert.
- Pod wiadomością (włączane w Ustawienia → Czaty): liczba hopów, trasa (trace), ile razy odebrano, SNR.
- Po dotknięciu wiadomości: reakcje, szczegóły, „Pokaż trasę na mapie”, Wspomnij, DM, Kopiuj, Przekaż dalej, Zablokuj.
  Niepewny hash ścieżki (kilka repeaterów z tym samym kodem) → na mapie obie możliwości, na liście „wybrano najbliższy”.

## 3. Kolejność prac

0. ✅ Szkielet: repo, buildy, Parowanie, Pulpit z prawdziwymi danymi, Ustawienia (wersja 0.1.0).
1. Czat i węzły.
   - ✅ Część 1 (0.2.0): kanały, DM, roomy (odbiór), ACK i 3 próby, informacje pod wiadomością, lista węzłów,
     Ustawienia → Czaty. Historia w IndexedDB (zamiast SQLite — bez dodatkowej wtyczki natywnej).
   - ✅ Część 2 (0.3.0): opcje wiadomości, reakcje, trasa na mapie (Leaflet lokalnie + kafelki OSM), szybkie wiadomości,
     logowanie do roomu (hasło na razie w pamięci aplikacji; w etapie 3 przeniesienie do pęku kluczy / Keystore).
   - Do zrobienia później: powiadomienia o wiadomościach (wymaga wtyczki natywnej), format reakcji do sprawdzenia
     z innymi aplikacjami.
2. ✅ Narzędzia (0.4.0): Discovery (CONTROL_DATA 0x80, odpowiedzi 0x8E), Trace (CMD 36, wynik 0x89, trasa tam
   i z powrotem), Widmo (log RX 0x88 + STATS radio co 2 s), adverty. Linia wzroku — później (potrzebny model terenu).
3. ✅ Moje repeatery (0.5.0): logowanie (26 → 0x85/0x86), status (27 → 0x87, RepeaterStats), telemetria (39 → 0x8B, LPP),
   sąsiedzi (50 z REQ 0x06 → 0x8C), CLI (wiadomość typu 1, odpowiedź jako wiadomość typu 1), hasła: capacitor-secure-storage-plugin.
4. ✅ Mapper SF6 (0.6.0): api.php Mappera SF6 (config, repeaters, challenge, login z podpisem 33/34/35, submit),
   discovery tylko repeatery (maska 1<<2), próbki w formacie Mappera (uid, ts, lat, lon, acc, rpt 8 B, snr, usnr, rssi,
   freq, bw, sf, cr, tx, pb, sid, prof=0). Wtyczki: @capacitor-community/background-geolocation, keep-awake.
   Bez natywnej blokady uśpienia procesora (SF6Native z Mappera) — praca przy zgaszonym ekranie do sprawdzenia.
5. ✅ 0.7.0: ciemne mapy (CARTO dark_all), Węzły zapisane/usłyszane (PUSH 0x8A = advert spoza kontaktów), ulubione =
   bit 0 flag kontaktu (zmiana przez CMD 9 z pełną ramką kontaktu), auto-dodawanie: CMD 38 (manual_add) + CMD 58/59
   (bity typów 1–4, bit 0 nadpisywanie), usuwanie CMD 15, sąsiedzi stronami po 14.
6. Do zrobienia: powiadomienia o wiadomościach, linia wzroku, sprawdzanie aktualizacji APK w aplikacji.

## 4. Zasady współpracy

- Wszystko po polsku. Przy większych zmianach wyglądu najpierw makieta, potem kod.
- Po każdym etapie: lista plików do wgrania przez GitHub (bez poleceń git), sha256, zaktualizowany PRZEKAZANIE.md.
- Nowe wersje APK/IPA tylko na wyraźne polecenie.
- Testy: Playwright z atrapą radia (`tests/mock-ble.js`); ramki budowane wg `examples/companion_radio/MyMesh.cpp`.

## 5. Stan techniczny (0.2.0)

- Repozytorium: `aventurovan/meshspeed` (prywatne). Kod wrzucany bezpośrednio do repo (token z dostępem tylko do tego repo).
- Hosting: workflow „Wyślij na hosting” (FTP, sekrety FTP_HOST/USER/PASSWORD/DIR) wgrywa `www` → `meshspeed/` i stronę APK;
  „Zbuduj APK” sam wgrywa plik do `meshspeed/apk/`. Sekrety klucza podpisu: MS_KEYSTORE_BASE64/PASSWORD, MS_KEY_ALIAS=ms, MS_KEY_PASSWORD.
- Trasa / ×N pod wiadomością: łączenie wiadomości z logiem odbioru (0x88) po hashu kanału (pierwszy bajt SHA-256
  klucza) albo bajcie nadawcy i liczbie hopów; kolejne identyczne pakiety zwiększają ×N. Echo własnej wiadomości
  na kanale: pierwszy pakiet z tym hashem kanału i hops > 0 w ciągu 15 s po wysłaniu. **Sprawdzić na radiu.**

- `protocol.js`: kody komend/odpowiedzi/pushy z aktualnego firmware, parsowanie SELF_INFO, DEVICE_INFO, baterii,
  statystyk, zmiennych (`gps`), kontaktów, logu RX (0x88) i advertów.
- Stan GPS: zmienna radia `gps` = 1 i pozycja ≠ 0 → „GPS fix”; `gps` = 1 bez pozycji → „GPS: szukam”;
  `gps` = 0 → „GPS wył.”; brak zmiennej → „bez GPS” (radio bez modułu). **Do sprawdzenia na prawdziwym radiu.**
- „Węzły w zasięgu teraz”: unikalni sąsiedzi słyszani bezpośrednio w ostatnich 30 min (ostatni hop ścieżek floodu
  i adverty zero-hop z logu RX).
- Bateria: przybliżona krzywa Li-ion (3,90 V ≈ 72%); CAIRN pokazuje dla tego samego napięcia więcej — do ustalenia.
- Ekrany etapów 1–4 to na razie plansze z opisem, co w nich będzie.

## Aktualizacja firmware repeatera przez Bluetooth (0.38.0, funkcja testowa)

- Wtyczka `plugins/meshspeed-dfu` (lokalny pakiet npm `file:`; `cap sync` sam dopisuje ją do SPM i Gradle):
  iOS `MeshDfuPlugin.swift` (NordicDFU 4.17.0 przez SPM), Android `MeshDfuPlugin.java` + `DfuService`
  (no.nordicsemi.android:dfu 2.11.0, bez usługi pierwszoplanowej — aplikacja musi być na ekranie).
  JS: `www/js/dfu.js` (manifest flashera, pobranie i sprawdzenie .zip, skanowanie, start), `www/js/ui-rptfw.js` (ekran).
- Blokada: tylko płytki nRF52 z listy `BOARDS` (nazwa z komendy `board`) i bootloader z „OTAFIX” w `get bootloader.ver`.
- Widoczne po włączeniu „Funkcje testowe” (`ms.testFeatures`). Test: `tests/test_rptfw.py` (atrapa `__MS_MOCK_DFU`).
- Do sprawdzenia na sprzęcie: RAK4631 i Xiao nRF52 z OTAFIX — lokalnie, potem `start ota` przez sieć.
