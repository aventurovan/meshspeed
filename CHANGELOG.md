# MeshSpeed — historia zmian

## 0.59.0 — 2026-12-15

- **Bateria repeatera: typ ogniwa i próg alarmu.** Dotknięcie kafelka „Bateria” w zarządzaniu repeaterem otwiera arkusz: typ ogniwa (MeshCore liniowo / Li-ion / LiFePO4) i „Alarm niskiej baterii poniżej” (domyślnie 3,60 V, dla LiFePO4 3,10 V; można wpisać własny). Ustawienie jest osobne dla każdego repeatera i zostaje w telefonie. Procent i alarm na liście repeaterów, w widżecie „Moje repeatery” i w „Alarmach” liczą się wg niego.
- Poprawka z 0.58.0: opcje krzywej w „Kalibracji baterii” były przesunięte (kolizja nazwy stylu z nową opcją klucza w kopii).
- Test: `test_rpt_bateria.py`.

## 0.58.0 — 2026-12-15

- **Kopia konfiguracji: nazwa radia i klucz prywatny.** Przy zapisie nowa opcja „Dołącz klucz prywatny” (domyślnie wyłączona, z dodatkowym potwierdzeniem; plik dostaje dopisek `-z-kluczem`). Gdy radio nie wydaje klucza, opcja jest wyszarzona. Przy odczycie dwie nowe pozycje, obie domyślnie odznaczone: „Nazwa radia” i „Klucz prywatny (tożsamość)”. Przed przeniesieniem klucza arkusz pokazuje tożsamość „teraz” i „po zmianie” oraz ostrzeżenie o starym radiu. Klucz jest wgrywany na końcu (po kanałach i kontaktach), po nim radio się restartuje. Kopia z kluczem nie trafia do schowka.
- **Sąsiedzi repeatera: „Zakończ teraz”.** Wykrywanie 0-hop nie wymaga już czekania 60 s — przycisk od razu pobiera listę i odblokowuje przyciski.
- Testy: `test_kopia_klucz.py`, rozszerzony `test_sasiedzi.py`.

## 0.57.0
Poprawki po audycie bezpieczeństwa i kodu wersji 0.56.1.

**Bezpieczeństwo**
- Strona konfiguracji z linku (`setup/`): dane z linku nie mogą już wstrzyknąć kodu na stronę (pole SF); skrypt strony w osobnym pliku.
- Sprawdzanie nowej wersji: numer wersji i nazwa pliku APK z serwera są sprawdzane wzorcem, zanim trafią na ekran i do pobierania.
- Identyfikatory repeaterów z serwera mapy są sprawdzane (tylko hex) i wstawiane bezpiecznie.
- Linki `meshspeed://` z zewnątrz: nawigacja i discovery od razu, a advert, start mapowania i rozłączenie radia dopiero po potwierdzeniu.
- Hasła repeatera (gościa, tylko do odczytu) nie są już zapisywane w pamięci aplikacji. Klucz prywatny radia przy aktualizacji firmware trafia do bezpiecznego magazynu telefonu (Keychain / Keystore), a klucz repeatera nie jest kopiowany do schowka.
- Pliki z kopią i kluczami zapisane do udostępnienia są kasowane po 10 minutach i przy starcie aplikacji.
- Wersja WWW: polityka CSP i nagłówki bezpieczeństwa. Firmware: suma SHA-256 sprawdzana zawsze, gdy manifest ją podaje (także ESP32 i RP2040); bez możliwości sprawdzenia aplikacja nie wgrywa.
- Budowanie: wysyłka na serwer z wymuszonym szyfrowaniem i sprawdzaniem certyfikatu, mniejsze uprawnienia, przypięty skrypt zrzutów, repozytorium JitPack tylko dla jednej biblioteki.

**iOS**
- Numer wersji w paczce IPA: konfiguracja Release miała od 0.40.0 starą wersję (aplikacja przedstawiała się jako 0.40.0, widżety jako bieżąca). Wyrównane; budowanie sprawdza zgodność wersji aplikacji i widżetów.
- Linki `meshcore://` (kanał, kontakt) otwierają MeshSpeed także na iPhonie.

**Działanie**
- Lista czatów: przytrzymanie rozmowy otwiera tylko menu rozmowy (stary kod dodatkowo pytał o usunięcie kanału).
- Repeater: telemetria używa stałej trasy tak jak status i CLI.
- Wiadomości: błąd radia przy oddawaniu wiadomości nie jest już traktowany jak „koniec kolejki” — pobieranie jest ponawiane. Dziennik nie pokazuje fałszywego „zapis trwa za długo”. Trasa i SNR przypisywane do wiadomości w kolejności odbioru.
- Trasy z 3-bajtowymi kodami nie są już pokazywane jako flood; „bezpośrednio” rozpoznawane także przy kodach 2- i 3-bajtowych.
- Połączenie WiFi: adres radia widoczny na pulpicie, w „O radiu” i w Połączeniach; „Połącz” działa też dla zapisanego radia WiFi; w Ustawieniach widać adres WiFi radia.
- Bluetooth: bez podwójnego łączenia po zbyt małym pakiecie, bez wiszącego połączenia po nieudanym włączeniu powiadomień, bez podwójnych ramek w przeglądarce.
- Aktualizacja firmware przez Bluetooth: po zawieszeniu i przerwaniu można wznowić bez restartu aplikacji.
- Kopia radia przywraca strefę czasową i ustawienia radia także bez kanałów. Mapper i tracker: polecenia przez wspólną kolejkę radia.
- Drobne: dzielenie przez zero w kalibracji baterii i w profilu LOS, nieznany kafelek w zapisanym układzie pulpitu, anulowanie pytania o SF8 tłem.

**Wydajność**
- Historia rozmowy czytana od najnowszych tylko w potrzebnej liczbie (wcześniej cały kanał przy każdym powiadomieniu).
- Statystyki Mappera: wyszukiwarka przelicza po chwili bez pisania. Zasięg LOS: pamięć kafelków terenu nie obcina tego, co potrzebne do bieżącego liczenia.

## 0.56.1
- Discovery: dotknięcie repeatera z listy odpowiedzi otwiera **zarządzanie RPT** (logowanie, status, ustawienia). Gdy repeatera nie ma w kontaktach radia, a aplikacja zna jego advert, najpierw dodaje go do kontaktów.

## 0.56.0
- Zarządzanie RPT → Sąsiedzi: widok **Lista / Mapa** (linie od repeatera do sąsiadów w kolorze SNR, z wartością SNR; sąsiedzi bez pozycji wypisani pod mapą).
- **Wykryj sąsiadów** (admin): repeater wysyła zapytanie 0-hop, pasek postępu do 60 s, lista odświeża się sama (20, 40 i 60 s), nowi oznaczeni „nowy”.
- **Usuń wszystkich** i usuwanie pojedynczego sąsiada (admin, z potwierdzeniem). Dotknięcie sąsiada: SNR, kiedy słyszany, odległość, Pokaż na mapie, Otwórz repeater.

## 0.55.1
- Wiadomości: pobieranie z radia nie staje już, gdy zapis jednej wiadomości w pamięci telefonu się zawiesi (Safari/iOS potrafiło nie zgłosić zakończenia zapisu — pobieranie stawało, a kolejne wiadomości z radia przepadały). Zapis ma limit czasu, pobieranie idzie dalej.
- Otwieranie rozmowy: błąd odczytu historii nie blokuje już dopisywania nowych wiadomości.
- Dziennik (Połączenia → Dziennik): wpisy „pobrano z radia N wiadomości” i błędy pobierania.

## 0.55.0
- Moje repeatery: **Obserwuj baterię i temperaturę** (MeshCore 1.19, subskrypcja telemetrii). Repeater co minutę sprawdza czujniki i sam wysyła odczyt, gdy napięcie zmieni się bardziej niż próg (0,05 / 0,1 / 0,2 V) albo temperatura o 2 °C — bez odpytywania. Opcjonalny **alarm baterii**: powiadomienie, gdy napięcie spadnie poniżej podanej wartości.
- Subskrypcja trwa godzinę — aplikacja sama ją odnawia (także po ponownym połączeniu radia; gdy repeater zapomni sesję, loguje się zapamiętanym hasłem). Wymaga logowania hasłem tylko do odczytu albo administratora i regionu (repeater wysyła odczyty w regionie z zapytania albo w swoim domyślnym).

## 0.54.0
- MeshCore 1.19 — Ustawienia repeatera: **Hasło tylko do odczytu** (Dostęp) i **Lokalizacja w advercie**: brak / z ustawień / z GPS (Adverty). Na starszym firmware wiersze ukryte.
- Status GPS repeatera po polsku (np. „aktywny · 7 sat., fix 2 min temu · co 5 min”), odczytany ponownie po włączeniu GPS. Odmowy repeatera po polsku (1.19: hasła admina, gościa i tylko do odczytu muszą być różne).
- Zarządzanie RPT: rola po zalogowaniu — Admin, Tylko odczyt, Odczyt i zapis albo Gość (z uprawnień, które zwraca repeater).

## 0.53.2
- Rozmowa: wiadomość, która przyszła w trakcie otwierania kanału (np. pobieranie zaległych z radia zaraz po wejściu do aplikacji z Live Activity lub listy), nie ginie już z widoku — była na liście czatów i w Live Activity, a w rozmowie jej brakowało. Wiadomości z czasu wczytywania są dokładane do historii.
- Otwarta rozmowa po pobraniu wiadomości z radia i po powrocie do aplikacji dociąga z pamięci telefonu to, czego mogła nie dostać.
- Zapis wiadomości czeka na potwierdzenie bazy (iOS może uśpić aplikację zaraz po odebraniu wiadomości w tle).

## 0.53.1
- Parowanie z „Pokaż wszystkie urządzenia Bluetooth”: przy wielu urządzeniach lista się przewija (przycisk „Szukaj ponownie” zostaje widoczny), a aplikacja już nie zamarza — lista odświeża się co 400 ms w miejscu zamiast przebudowy przy każdym ogłoszeniu, wiersze nie przeskakują pod palcem, radia MeshCore na górze, najwyżej 80 urządzeń.

## 0.53.0
- Ustawienia → **Kalibracja baterii**: procent baterii z napięcia wg wybranej krzywej — MeshCore (liniowo 3,0–4,2 V, jak dotąd), Li-ion (typowa krzywa 18650 / LiPo), LiFePO4 albo własna tabela 100/80/60/40/20/0% → V (z „Wpisz obecne” i „Wczytaj z krzywej Li-ion”). Wykres krzywej z obecnym odczytem.
- Kalibracja osobno dla każdego radia; działa na pulpicie, w pierścieniu, „O radiu”, ekranie Bateria, powiadomieniu i widżecie telefonu. Repeatery dalej liczone jak w MeshCore.
- Ekran Bateria: poprawiony opis (wcześniej podawał krzywą Li-ion, a liczył liniowo) — teraz link do kalibracji.

## 0.52.9
- iPhone: po powrocie w zasięg radia z otwartą aplikacją — zamiast czekać na systemowe połączenie oczekujące (bywało, że iOS go nie kończył i aplikacja wisiała na „Łączę…” do wyłączenia radia) aplikacja anuluje je i łączy się aktywnie co kilka sekund. Połączenie oczekujące zostaje tylko w tle; schowanie aplikacji w trakcie odliczania od razu je zakłada.
- Połączenia → Dziennik: zapis zerwań, prób i przywróceń połączenia z godziną (także w tle) — do diagnozy problemów z ponownym łączeniem.

## 0.52.8
- Repeater, trasa „Flood”: aplikacja nie kasuje już trasy przed każdym logowaniem i odczytem — używa trasy, którą radio zapamiętało z floodu. Logowanie zapamiętaną albo ręcznie ustawioną trasą (stała, bezpośrednio): do 3 prób; gdy repeater nie odpowie — szukanie trasy floodem (radio zapamięta nową). Na przycisku widać próbę („Loguję zapamiętaną trasą 2/3…”, „szukam floodem…”).
- Gdy stała trasa nie odpowie 3 razy, a flood się uda: komunikat i do końca połączenia trasa z floodu. Przełączenie ze stałej trasy na flood kasuje ręczną trasę w radiu.

## 0.52.7
- Repeater → Trasa do repeatera: trzecia opcja „Bezpośrednio” (0 hop) — przy repeaterze logowanie i polecenia idą wprost, bez floodu. Pod spodem „Teraz w radiu”: trasa zapisana w kontakcie radia (flood, bezpośrednio albo kody hopów z nazwami repeaterów).

## 0.52.6
- Repeater (admin): zegar w przyszłości — przycisk „Cofnij zegar”: polecenie MeshCore „clkreboot” (zegar na 15.05.2024 i restart), potem aplikacja sama loguje się ponownie (zapamiętane hasło) i ustawia czas z telefonu. Zwykły restart nie zawsze cofał zegar.

## 0.52.5
- iPhone: po utracie połączenia aplikacja od razu zostawia systemowi oczekujące połączenie z radiem (wcześniej dopiero po dwóch szybkich próbach — a przerwa między nimi w tle stawała, więc łączenie ruszało dopiero po otwarciu aplikacji). Między próbami w tle nie ma już odliczania ani skanowania z limitem czasu.

## 0.52.4
- Ustawienia repeatera wczytują się szybciej: po wejściu tylko Podstawowe i Radio (7 pytań zamiast ~30), pozostałe sekcje zwinięte i czytane dopiero po rozwinięciu. Ostatnie wartości i rozwinięte sekcje zapamiętane na telefonie dla każdego repeatera — ekran otwiera się od razu z ostatnim odczytem („2 dni temu”). Odświeżanie jednej sekcji albo wszystkich rozwiniętych; czytelniejsza ikona odświeżania.

## 0.52.3
- Poprawka: odpowiedź repeatera, która przyszła po czasie, trafiała do następnego polecenia (np. kafelek Firmware pokazywał nazwę repeatera, a w Ustawieniach wartości mogły się przesunąć). Polecenia do jednego repeatera idą teraz po kolei, a spóźniona odpowiedź jest odrzucana. Kafelek Firmware przyjmuje tylko numer wersji.

## 0.52.2
- Pulpit → kafelek Akcje: mniejsze przyciski (ikona, nazwa i stan w jednym wierszu) — Advert: kiedy wysłany, Discovery: ile RPT w zasięgu, Moje RPT: ile i ile offline (bez advertu od doby), Lokalizacja: czy udostępniam.

## 0.52.1
- Ustawienia repeatera → Klucz prywatny: „Eksportuj klucz” — zapis pliku z kluczem (do przywrócenia tożsamości repeatera). Działa z firmware SF6 z eksportem klucza (na razie wersja testowa); oficjalny firmware oddaje klucz tylko przez USB — aplikacja mówi to wprost. „Importuj klucz” przyjmuje też zawartość tego pliku.
- Poprawka: ekran Statystyki RPT i Ustawienia repeatera miały wspólne identyfikatory elementów.

## 0.52.0
- Repeater (admin) → „Ustawienia”: wszystkie ustawienia repeatera MeshCore przez sieć — nazwa, lokalizacja (też z telefonu), właściciel; radio (częstotliwość, BW, SF, CR — z restartem), moc TX, airtime factor; repeat, maks. skoków floodu, wykrywanie pętli; interwały advertów i skoki advertu flood; hasło admina i gościa, dostęp tylko do odczytu; regiony (dodaj, domowy, usuń); oszczędzanie energii, GPS i lokalizacja z GPS, przyczyna ostatniego startu; klucz publiczny, czyszczenie statystyk, wyłączenie; odbiornik (CAD, wzmocnienie RX, próg zakłóceń, opóźnienia, reset AGC); tymczasowe radio; import klucza prywatnego.
- Przełączniki i wybory czekają na „Zapisz”, okno edycji zapisuje od razu; do repeatera idą tylko zmienione ustawienia. Ustawienia, których firmware nie obsługuje, są ukryte.
- „Zmień nazwę” przeniesione do ustawień.

## 0.51.4
- iPhone: po utracie połączenia z radiem (telefon poza zasięgiem) aplikacja po dwóch szybkich próbach zostawia w systemie oczekujące połączenie — iOS sam łączy się z radiem, gdy telefon wróci w zasięg, i budzi aplikację także w tle. Wcześniej ponawianie stało, dopóki aplikacja była w tle.
- Po ponownym połączeniu w tle wiadomości są pobierane od razu po powitaniu radia, przed pełną listą kontaktów.
- Powrót do aplikacji: przy zerwanym połączeniu łączy od razu (bez czekania na odliczanie) i dociąga wiadomości.

## 0.51.3
- Wiadomości, które czekały w radiu, gdy aplikacja była rozłączona, mają po pobraniu swoją godzinę z pakietu (zegar nadawcy), a nie godzinę synchronizacji, i trafiają na właściwe miejsce w rozmowie. Wiadomości odbierane przy połączeniu — jak dotąd godzina odbioru.

## 0.51.2
- Zapis plików w aplikacji (kopia konfiguracji, firmware z „Wgraj przez USB”): plik trafia do systemowego okna „Udostępnij” — iPhone: „Zachowaj w Plikach”, Android: Dysk, Pobrane, komunikator. Wcześniej w aplikacji plik się nie zapisywał. Wymaga nowej wersji APK/IPA.

## 0.51.1
- Status repeatera (admin): nowe kafelki „Zegar” (data i godzina repeatera) i „Firmware” (wersja), odczytywane po każdym odświeżeniu statusu.

## 0.51.0
- Funkcje testowe: „O radiu” → „Firmware radia” — aktualizacja połączonego companiona nRF52 przez Bluetooth do companion SF6 z flashera. Przed wysyłką kopia radia (nazwa, parametry, kanały z kluczami, kontakty, klucz prywatny), po restarcie aplikacja sama łączy się ponownie, porównuje radio z kopią i uzupełnia tylko to, czego brakuje. Bez łatki firmware — companion ma usługę DFU na sparowanym połączeniu.

### 0.50.0 — wzmianka przesunięciem
- Czat: przesunięcie cudzej wiadomości w prawo (jak w WhatsAppie) wstawia „@[nadawca] ” do pola wiadomości.
  Po przekroczeniu progu pojawia się znak @ i krótka wibracja; krótkie przesunięcie i przewijanie nic nie robią.
### 0.49.1 — Pulpit
- Pod „MeshSpeed” nie ma już nazwy radia, ustawień radia i znacznika GPS — są w kafelkach.
- Kafelek „Radio i dzień” domyślnie na górze Pulpitu (nowe instalacje, „Przywróć pulpit startowy” i — jednorazowo —
  istniejące układy; usunięty w Dostosuj już nie wraca).
### 0.49.0 — kafelki na Pulpicie
- Nowa grupa widżetów „Kafelki” (Dostosuj → Dodaj): Radio i dzień (nazwa, płytka · firmware, wschód i zachód słońca),
  Bateria (procent z oceną: dobra ≥ 50%, średnia 20–50%, niska < 20%; napięcie, pasek), Połączenie (Bluetooth/WiFi,
  stan, PIN; po rozłączeniu dotknięcie łączy), Radio (MHz, preset, SF · BW, CR · moc), GPS (źródło, współrzędne,
  udostępnianie), Węzły, Czaty (nieprzeczytane, 2 ostatnie rozmowy), Akcje (Advert, Discovery, Moje RPT,
  Lokalizacja + Narzędzia). Dochodzą do obecnych widżetów; kafelki dodają się w połowie szerokości.
- Wschód i zachód słońca dla pozycji telefonu, a gdy jej brak — radia.
- iPhone: powrót aplikacji na miejsce po schowaniu klawiatury działa od startu (wcześniej dopiero po kliknięciu
  „Połącz urządzenie”).
### 0.48.2 — bateria jak w MeshCore
- Procent baterii liczony tak jak w firmware MeshCore: liniowo 3,0–4,2 V (wcześniej krzywa LiPo z Meshtastic).
- Repeatery: obok napięcia procent (kafelek „Bateria”, lista repeaterów, widżet na Pulpicie, ostrzeżenia).
### 0.48.1 — aktualizacja przez Bluetooth: stare parowanie
- „Error 14: Peer removed pairing information” przy wysyłaniu firmware/OTAFIX: zamiast zwalniania prędkości aplikacja
  mówi, co zrobić — zapomnieć płytkę w ustawieniach Bluetooth telefonu (iPhone / Android osobno), potem „Wznów”.
- Na ekranach aktualizacji (repeater, OTAFIX, USB) nie wyskakuje arkusz „Radio nie odpowiada poprawnie”.
### 0.48.0 — Sprawdź zasięg, trace do 32 repeaterów
- Narzędzie „Co tu słychać?” → „Sprawdź zasięg”: companion z anteną 2 m. Punkt z mapy, współrzędne albo moja pozycja.
  Najpierw najbliższe możliwe repeatery z rzeźby terenu (do 8 w promieniu 25 km, dalej do 150 km tylko z LOS), z oceną,
  odległością i szacowanym tłumieniem; linie na mapie z km. Pomiary Mappera z okolicy — osobna sekcja pod spodem.
  Bez czystej LOS — propozycja miejsca na nowy repeater. „LOS do repeatera” bez zmian.
- Trace: do 32 repeaterów w trasie (wcześniej 8). Gdy radio utnie odpowiedź za długiej trasy — czytelny komunikat.
### 0.47.0 — trace z odległościami i na mapie
- Wynik trace: obok godziny czas pakietu w ms (od wysłania do powrotu), przy „Ty” — „odebrano po … ms”.
- Odległość w km między kolejnymi hopami oraz suma: w jedną stronę, tam i z powrotem, najdłuższy skok. Pozycje
  z kontaktów radia, a gdy ich brak — z bazy MeshCore Płd. Hop bez pozycji: suma z „≥”.
- Przełącznik Lista / Mapa: odcinki w kolorze gorszego SNR (tam / z powrotem), km na każdym odcinku, kody hopów;
  dotknięcie odcinka pokazuje km i SNR w obie strony. Odcinek przez hop bez pozycji — przerywana linia.
- Trace: pole „Wklej trasę” — kody oddzielone przecinkiem, spacją albo strzałką (np. c2c2,bebe,0c8b,5261,3a22).
### 0.46.0 — porządek na mapach
- Nazwy przy punktach na wszystkich mapach: sam tekst z ciemną obwódką, bez czarnych prostokątów. Nazwy nie nachodzą
  na siebie — przy ścisku zostaje ta ważniejsza (ulubione, repeatery i roomy przed resztą), pozostałe pojawiają się
  po przybliżeniu.
- Mapa węzłów: jeden rząd filtrów. Warstwy (kontakty radia, usłyszane, baza MeshCore Płd.), nazwy na mapie
  (wszystkie / bez nakładania / brak) i grupowanie są pod przyciskiem warstw na mapie.
- Gęste miejsca łączą się w kółko z liczbą węzłów; dotknięcie przybliża, a gdy węzły stoją w jednym miejscu — pokazuje
  ich listę.
- Dotknięcie punktu pokazuje kartę węzła z akcjami (Trace / Zarządzaj / Napisz / Wejdź, „⋯” — pełne opcje) zamiast dymka.
- Mapa nie przerysowuje się już bez zmiany danych (nie gubi dotknięć).
- Trasa wiadomości: kropki repeaterów leżą dokładnie na końcach linii (wcześniej były przesunięte w prawo i w dół).
### 0.45.2 — kontakty
- Pobieranie kontaktów przy łączeniu nie urywa się, gdy w tym samym czasie radio odrzuci inne pytanie (wcześniej lista
  mogła skończyć się po kilku kontaktach, a licznik na Pulpicie pokazywał np. 5 zamiast 210).
- Automatyczne usuwanie węzłów liczy wiek po czasie radia, kiedy węzeł ostatnio się odezwał, a nie po dacie z jego
  advertu (repeater po restarcie bez ustawionej godziny wysyła datę sprzed lat i był kasowany, choć słychać go na bieżąco).
  Usuwanie działa tylko przy pełnej liście kontaktów; bez tej informacji (starszy firmware) nic nie usuwa.
- Węzły: filtr „Kontakty” nazywa się teraz „Klient”.
### 0.45.1 — długie trasy i przesunięty ekran
- Pod wiadomością trasa dłuższa niż 5 hopów jest skracana (dwa pierwsze → … → dwa ostatnie kody; całość w menu
  wiadomości). Długie trasy i bardzo długie słowa nie rozpychają już ekranu rozmowy w poziomie.
- iPhone: po schowaniu klawiatury aplikacja wraca na miejsce (wcześniej potrafiła „podjechać” do góry razem z paskiem
  zakładek). Strona jako całość nie daje się już przewinąć.

### 0.45.0 — wszystkie trasy wiadomości
- Kanały: aplikacja zapamiętuje trasę każdej kopii wiadomości (do 8, przez 3 minuty od pierwszej). W menu wiadomości
  „Wszystkie trasy (n)” — mapa z trasami w różnych kolorach (wspólne odcinki jako kolorowe paski), lista tras z kodami,
  liczbą hopów, SNR i godziną; dotknięcie trasy wyróżnia ją i rozwija hopy. Repeater bez pozycji — przerywana linia.
  Przy własnych wiadomościach to echa: widać, którędy rozeszła się wiadomość.

### 0.44.0 — wgrywanie przez Bluetooth: poprawki z testu na płytce
- Dziennik na ekranach wgrywania (OTAFIX, USB, aktualizacja repeatera) nie zwija się sam przy odświeżaniu postępu
  i trzyma się najnowszych wpisów.
- Strażnik końca wgrywania: gdy po 100% płytka nie potwierdzi zakończenia (45 s, bootloader 60 s), aplikacja przerywa
  sesję i sprawdza płytkę przez Bluetooth — firmware: jeśli płytka wyszła z trybu aktualizacji, idzie dalej
  (aktualizacja repeatera sprawdza wersję), jeśli nadal w nim czeka — komunikat i ponowienie; bootloader: sukces,
  gdy widać nowy bootloader OTAFIX („…_OTA”), inaczej bezpieczne ponowienie.
- W trakcie wgrywania przez Bluetooth (i minutę po nim) nie wyskakuje „Radio nie odpowiada poprawnie”.
- iPhone: pozycja telefonu (mapy, „moja pozycja”, wstaw pozycję, pozycja radia z telefonu) przez natywną lokalizację —
  koniec z pytaniem „localhost chce użyć Twojego położenia”.

### 0.43.4 — wskaźnik połączenia Bluetooth w OTAFIX
- Narzędzie „Bootloader OTAFIX (Bluetooth)”: podczas wgrywania karta stanu połączenia z płytką — łączenie,
  połączono z prędkością, „brak danych od … s” (żółty od 5 s, czerwony od 15 s), połączenie zerwane — oraz siła
  sygnału z wyszukiwania (paski). W trakcie wysyłania systemy nie podają bieżącego RSSI.

### 0.43.3 — karta Mappera tylko w zakładce Mapper
- Karta na ekranie blokady / zegarku (i powiadomienie Mappera na Androidzie) pokazuje Mappera tylko wtedy, gdy jesteś
  w zakładce Mapper albo trwa mapowanie. Po wyjściu z zakładki (bez mapowania) wraca zwykła karta radia i rozmów.

### 0.43.2 — zdalne „start ota” przed OTAFIX
- Aktualizacja firmware repeatera bez OTAFIX: nowy przycisk „Wyślij „start ota” i przejdź do OTAFIX” (wymaga admina).
  Po potwierdzeniu repeater przez sieć przechodzi w tryb aktualizacji, a narzędzie OTAFIX otwiera się z płytką,
  adresem repeatera i zaznaczonym „płytka w trybie aktualizacji”; na liście urządzeń ten repeater jest pierwszy.

### 0.43.1 — wylogowanie z repeatera
- Ekran repeatera: „Wyloguj — zaloguj się innym hasłem” (np. z gościa na admina); nowe hasło zastępuje zapamiętane.

### 0.43.0 — zegarek: Mapper i szybkie odpowiedzi
- Mapper poza aplikacją: po wejściu w zakładkę Mapper pojawia się karta „Mapper gotowy” z przyciskiem Start;
  podczas mapowania pokazuje pingi, odpowiedzi, liczbę repeaterów, ostatni ping i czas sesji z przyciskiem Stop;
  po zatrzymaniu wraca do „gotowy” z podsumowaniem sesji, znika po rozłączeniu radia.
  - iPhone: na karcie na ekranie blokady i w Dynamic Island; na Apple Watch (watchOS 11+) w Smart Stacku,
    z własnym małym układem. Przyciski Start/Stop działają bez otwierania aplikacji (iOS 17+).
  - Android: osobne, ciche powiadomienie Mappera (z licznikiem czasu), przenoszone na zegarek Wear OS.
- Powiadomienia o wiadomościach: szybkie wiadomości jako odpowiedź jednym dotknięciem — iPhone i Apple Watch:
  trzy pierwsze jako przyciski; Android i Wear OS: wszystkie jako gotowe odpowiedzi. Na Androidzie przycisk
  „Przeczytane” jest widoczny w powiadomieniu.

### 0.42.0 — stała trasa do repeatera
- Ekran repeatera → „Trasa do repeatera”: Flood (automatycznie) albo Stała trasa — kody repeaterów wybierane z listy
  jak w Trace (najwyżej 8). Trasa jest zapamiętana na stałe dla danego repeatera i używana przy logowaniu, statusie,
  telemetrii, sąsiadach, CLI i automatycznym odświeżaniu — przed każdym zapytaniem aplikacja wpisuje ją do radia.
- Gdy repeater nie odpowiada stałą trasą, pojawia się komunikat z wyborem „Spróbuj floodem” albo „Zmień trasę”.
- „Resetuj ścieżkę” nie kasuje włączonej stałej trasy.

### 0.41.0 — wygląd zgodny z makietą
- Okna opcji (rozmowa, wiadomość, węzeł, kanał, karta repeatera w Mapperze): ikona przy każdym wierszu, przycisk
  „Zamknij” na dole, bez dopisków objaśniających.
- Okno węzła: pod nazwą jedna linijka (typ · kod · advert · trasa) i dwa przyciski — repeater: Trace i Zarządzaj,
  room: Wejdź i Zarządzaj; companion: Napisz.
- Okno rozmowy: doszły „Dodaj do ulubionych” i „Znajdź trasę” (rozmowy prywatne).
- Lista czatów w szklanej karcie, okrągłe awatary, # kanału w kolorze akcentu.
- Rozmowa: w nagłówku „⋯” (opcje rozmowy) zamiast dzwonka i kosza; opis pod wiadomością zwykłą czcionką.
- Mapper: na karcie kratki pomarańczowy „Profil terenu”, na karcie repeatera pomarańczowy „Trace”; wiersze karty
  repeatera z ikonami; karta mocniej rozmywa mapę pod spodem (napisy z mapy nie prześwitują).
- Dostosuj pulpit: kolejność zmienia się przeciągnięciem za uchwyt, szerokość przełącznikiem ½ / cały;
  przyciski „Dodaj” w katalogu widżetów pomarańczowe.
- Okres w statystykach: „24 h”.

### 0.40.0 — tryb prosty i zaawansowany
- **Tryb aplikacji** (Ustawienia → Tryb aplikacji): Prosty — tylko Kontakty, Czaty i Ustawienia; Zaawansowany — jak dotąd
  (Pulpit, Czaty, Węzły, Narzędzia, Mapper). Pod spodem trzy osobne przełączniki zakładek: Pulpit, Narzędzia, Mapper —
  można ustawić własny zestaw. Wyłączona zakładka tylko znika z paska, dane zostają.
- Bez Pulpitu ekranem startowym są Węzły pod nazwą „Kontakty”, z kartą radia (nazwa, stan, bateria, Advert) na górze,
  a Ustawienia są zakładką w dolnym pasku. Zarządzanie repeaterem zostaje dostępne z karty węzła.
- Nowi użytkownicy po pierwszym połączeniu radia wybierają tryb; dotychczasowi zostają w zaawansowanym bez pytania.

### 0.39.2 — pomarańczowe przełączniki
- Włączone przełączniki są pomarańczowe (jak w makiecie), w całej aplikacji — wcześniej zielone.

### 0.39.1 — przytrzymanie wiadomości bez systemowego „Kopiuj / Sprawdź / Tłumacz”
- iPhone: po przytrzymaniu wiadomości na oknie opcji nie wyskakuje już systemowy pasek zaznaczania tekstu.
  Zaznaczanie tekstu przytrzymaniem jest wyłączone w całej aplikacji poza polami do pisania, konsolami i dziennikami;
  tekst wiadomości kopiuje się przyciskiem „Kopiuj” w oknie opcji.

### 0.39.0 — funkcje testowe: firmware przez USB (Android) i bootloader OTAFIX przez Bluetooth
Obie funkcje pojawiają się w Narzędzia → Moje urządzenia po włączeniu Ustawienia → O aplikacji → „Funkcje testowe”.
- **Wgraj firmware (USB)** — tylko Android, kabel OTG. Krok 1: wybór płytki z listy flashera meshcoresouth.pl
  (wszystkie z firmware repeatera SF6) i pobranie pliku na telefon ze sprawdzeniem sumy; plik zostaje w telefonie,
  więc wgrywanie działa potem bez internetu. Krok 2: nRF52 — restart w tryb DFU i wysyłanie przez bootloader
  (tak jak flasher na stronie), odczyt wersji po restarcie; ESP32 — esptool; opcja „Skasuj całą pamięć”.
  Płytki bez wgrywania przez port (RP2040, STM32): zapis pliku i instrukcja.
- **Bootloader OTAFIX (Bluetooth)** — dla płytki nRF52, która już jest w trybie aktualizacji. Ręczny wybór płytki,
  ostrzeżenie o ryzyku, trzy potwierdzenia, lista urządzeń do wskazania i końcowe pytanie; kontrola sumy SHA-256
  i zgodności SoftDevice przed wysłaniem. Po wymianie bootloadera propozycja wgrania firmware SF6 przez Bluetooth
  albo USB. Z ekranu aktualizacji repeatera (gdy brak OTAFIX) skrót otwiera narzędzie z płytką odczytaną zdalnie.
- Nowa wtyczka natywna MeshUsb (`plugins/meshspeed-usb`, Android, biblioteka usb-serial-for-android); wtyczka
  MeshDfu przyjmuje rodzaj paczki (aplikacja albo SoftDevice + bootloader).
- Suwak prędkości wysyłania jest wspólny dla aktualizacji repeatera i narzędzia OTAFIX.

### 0.38.1 — aktualizacja firmware: suwak prędkości wysyłania
- Na ekranie aktualizacji firmware repeatera (funkcja testowa) suwak „Prędkość wysyłania” — 7 stopni, od „najwolniej”
  do „najszybciej”. Ustawia, po ilu pakietach telefon czeka na potwierdzenie bootloadera (PRN 1–30); domyślnie
  jak dotąd: iPhone 12, Android 8. Wolniej = pewniej, gdy wysyłanie się zrywa.
- Po zerwanym wysyłaniu następna próba idzie automatycznie o stopień wolniej; suwak jest też przy „Wznów”.

### 0.38.0 — aktualizacja firmware repeatera przez Bluetooth (funkcja testowa)
- Nowa wtyczka natywna MeshDfu (`plugins/meshspeed-dfu`): biblioteki Nordic DFU (iOS 4.17.0, Android 2.11.0),
  legacy DFU bootloadera Adafruit/OTAFIX.
- Ekran „Aktualizacja firmware” z zarządzania repeaterem (przycisk widoczny po włączeniu Ustawienia → O aplikacji →
  „Funkcje testowe”, tylko dla admina): sprawdzenie `ver`, `board`, `get bootloader.ver`, baterii i pliku SF6
  w manifeście flashera (z sumą SHA-256), kopia ustawień repeatera w telefonie, `start ota` przez sieć, szukanie
  repeatera przez Bluetooth (Android po adresie MAC, iPhone po nazwie `…_OTA`), wysyłanie z postępem i prędkością,
  restart, ponowne logowanie i sprawdzenie wersji. Bez bootloadera OTAFIX aktualizacja jest zablokowana.
- Po nieudanej próbie: „Wznów” (OTAFIX czeka w trybie aktualizacji) albo „Restart repeatera”; „Znajdź urządzenie
  w trybie aktualizacji” z wyborem z listy.

### 0.37.0 — Mapper, etap 5: narzędzia LOS w Narzędziach
- Co tu słychać? (nowe): dotknij mapę, wpisz współrzędne albo użyj swojej pozycji — repeatery słyszane w promieniu
  1–3 km z liczbą pomiarów, najlepszym i średnim SNR oraz odległością; dotknięcie repeatera otwiera profil terenu.
  Miejsce bez pomiarów: szacunek z rzeźby terenu (do 25 km pełna ocena, do 150 km sam status LOS) i „Gdzie postawić
  repeater” — jedno miejsce albo para punktów łącząca to miejsce z siecią, z przejściem do „Nowy repeater”.
- Nowy repeater (nowe): przesuwalny punkt, wysokość masztu i odbiornika, obszar widoczny z punktu, ocena łączy do
  istniejących repeaterów (LOS, strefa Fresnela, tłumienie, profil terenu), ile zmierzonych miejsc z odpowiedzią i bez
  widać z punktu. Punkty pośrednie: wysokie miejsca łączące nowy punkt z siecią, z dwoma profilami, „Ustaw tu nowy
  repeater” i otwarciem w OpenStreetMap; szukane automatycznie, gdy punkt nie widzi żadnego repeatera.
- Zasięg LOS zastąpiony wersją dla 1–10 anten: repeatery (z mapy albo wyszukiwarki) i dowolne punkty (z mapy albo ze
  współrzędnych), wysokość anteny dla każdej (zapamiętana w telefonie, ⚠ przy domyślnej), łączny zasięg, obszar
  z zapasem i wkład każdej anteny („tylko on”). Wspólny LOS: część wspólna, repeatery wykluczone, tryb „min. N z M”,
  zawężenie ramką, płaty ze środkiem ciężkości, profile LOS do dotkniętego miejsca, zapis zestawów.
- Obliczenia przeniesione z Mappera SF6 bez zmian reguł (sama rzeźba terenu, K = 4/3, bez zabudowy i lasu).

### 0.36.0 — Mapper, etap 4: Statystyki i Statystyki RPT
- Zakładka Statystyki: przełącznik okresu (ten sam co filtr mapy), baza pomiarów (pingi, odpowiedzi, zeskanowany
  obszar, mapujący, słyszane repeatery), „Twoje pomiary” na mapie, rankingi „Najczęściej słyszane (pingi)”
  i „Największy zasięg”, lista repeaterów z wyszukiwaniem i sortowaniem, zdrowie repeatera (SNR w czasie),
  top mapujący (nowe kratki / pokryte kratki / pingi / km), podsumowanie bieżącej sesji.
- Twoje sesje mapowania: lista przejazdów wyliczona z Twoich pomiarów (przerwa ponad 10 min zaczyna nową sesję),
  podgląd sesji na mapie z trasą i wykres SNR w kolejnych pingach.
- Statystyki RPT (z karty repeatera na mapie i z listy repeaterów): podsumowanie, maksymalny i praktyczny zasięg,
  SNR w obie strony, RSSI, pokrycie, bilans łącza z oceną, wykres SNR a odległość, aktywność z 30 dni, sąsiedzi,
  najlepsze miejsca, top mapujący; ostrzeżenie, gdy repeater przestał odpowiadać. Przyciski: najdalszy punkt,
  pokaż na mapie, Zasięg LOS.
- Wszystko liczone w telefonie z pobranych pomiarów — działa też bez sieci na danych z pamięci.

### 0.35.2 — Obserwator: mniejsze punkty przy oddaleniu, pasek pakietów
- Punkty repeaterów zmniejszają się przy oddalaniu mapy (pełny rozmiar od zbliżenia 11).
- Zwinięty panel pokazuje trzy ostatnie pakiety jak pasek „NA ŻYWO” na mapie live: kolor typu, godzina, typ, nadawca
  advertu, liczba skoków, SNR, RSSI i trasa (kody repeaterów).

### 0.35.1 — Obserwator jak mapa live, obwódki kratek
- Obserwator: animacja pakietów przebudowana na wzór mapy live MeshCore Południe — kometa biegnie trasą skok po skoku
  (postój na każdym repeaterze), przebyty skok się rozświetla, repeater błyska, przy moim radiu rozchodzi się fala;
  skoki używane co najmniej 2 razy w 10 minut są podkreślone poświatą. Advert zaczyna się u nadawcy (gdy znana
  pozycja), animowane są też pakiety słyszane bezpośrednio. Nierozpoznany repeater = linia przerywana.
- Obserwator: zwinięty panel nie zostawia już pustego pola pod mapą (mapa wypełnia ekran) i pokazuje ostatni pakiet
  zamiast tekstu z innego narzędzia. Repeatery są białe, żeby nie myliły się z kolorem pakietów prywatnych.
- Mapper: obwódki kratek widać też przy suwaku ustawionym na gęstsze kratki (cieńsza linia dla małych kratek).

### 0.35.0 — Mapper, etap 3: mapa pomiarów jak w Mapperze SF6
- Kratki: nowa tabela rozmiarów (4 m – 34 km, zależnie od zbliżenia) i suwak „Wielkość kratek” (−3…+3) z podpowiedzią,
  ile metrów ma kratka przy bieżącym zbliżeniu. Kolor = najlepszy sygnał w kratce; szara = same pingi bez odpowiedzi.
- Ustawienia mappera → Mapa: kolor kratek według SNR odbioru / SNR u repeatera / RSSI, pokazywanie miejsc bez
  odpowiedzi, filtry (repeater — z obrysem zasięgu, profil pomiaru, okres: cały / 24 h / 7 dni / 30 dni), podkład
  ciemny / jasny / standardowy, „Podążaj za moją pozycją”, legenda z liczbą pomiarów.
- Na mapie jeden przycisk „Warstwy” zamiast dwóch: Repeatery, Nazwy repeaterów, Pomiary (kratki), Linie i obrysy
  zasięgu, Mapa cieplna zasięgu (domyślnie wyłączona) i Repeatery SF8 z MeshCore Polska (domyślnie wyłączone).
- Legenda nad paskiem mapowania; aktywne filtry widać nad legendą i wyłącza się je jednym dotknięciem.
- Karta kratki (dotknij kratkę): najlepszy sygnał, pingi, braki odpowiedzi, repeatery słyszane w kratce z liczbą
  pingów i odległością, kto i kiedy mierzył, „Linie do repeaterów”, „Profil terenu” (otwiera LOS z gotowym
  repeaterem i punktem).
- Karta repeatera (dotknij repeater): pingi, maksymalny i praktyczny zasięg, „Pokaż tylko ten repeater”, „Profil LOS
  do repeatera” z mojej pozycji, „Pokaż najdalszy punkt”, „Zasięg LOS”, „Trace”; na mapie linie do miejsc, gdzie był
  słyszany. „Statystyki RPT” dojdą w kolejnym etapie.
- CAR RPT nie są pokazywane na mapie ani w kratkach.
- Pomiary zostają w pamięci telefonu: po ponownym otwarciu mapa ma je od razu, a z serwera dociąga tylko nowsze
  (odświeżanie co 30 s; po usunięciu danych przez moderatora pamięć odświeża się sama).

### 0.34.0 — Mapper, etap 2: okno LIVE, pasek mapowania, przełącznik widoków
- Ekran mappera: u góry przełącznik Mapa / Log / Statystyki i przycisk ustawień (nie zasłania okna LIVE).
- Okno LIVE na mapie w trzech stanach: belka z dwoma najlepszymi repeaterami ostatniego pingu, rozwinięta lista do
  10 ostatnich pingów z odpowiedzią (najnowszy podświetlony, starsze przygaszone) i wyłączone (zostaje przycisk LIVE).
  Dotknięcie okna zwija / rozwija, każdy start mapowania otwiera belkę; zmiana stanu ponownie centruje mapę
  w widocznej części.
- Pasek mapowania na dole mapy: kropki stanu BT / GPS / Ekran / Serwer, tarcza odliczania do pingu, stan
  (odstęp, pauza, powód pominięcia), przycisk Połącz / Start / STOP z potwierdzeniem; przy wyłączonym LIVE — dwa
  ostatnie odczyty.
- Przyciski na mapie: zoom, kratki, repeatery, moja pozycja, licznik sesji (z odpowiedzią / bez) i LIVE.
  Przy pingu pierścień rozchodzący się z pozycji i linie do repeaterów w kolorze sygnału.
- Log: duża tarcza, liczniki, ostatni ping z RSSI i dziennik sesji z filtrami.
- Ustawienia mappera jako osobny ekran z zakładkami: Mapowanie (odstęp, źródło GPS, pauza, próg ruchu, błąd GPS,
  profil, dźwięk, ekran, CAR RPT), Mapa (zapowiedź), Konto (nick, stan, ponowne logowanie, kopiowanie klucza),
  Instrukcja. Statystyki — na razie zapowiedź i podsumowanie sesji.

### 0.33.0 — Mapper, etap 1: rdzeń mapowania jak w Mapperze SF6
- Ustawienia mapowania (przycisk na pasku mappera): pauza na postoju (wł./wył.), próg ruchu 10–200 m (25),
  maks. błąd GPS 5–500 m (50), dźwięk przy odpowiedzi, „Nie wygaszaj ekranu”, profil pomiaru (antena, sposób) —
  profil trafia do każdej próbki (`prof`), tak jak w Mapperze.
- CAR RPT: lista wykluczonych repeaterów (własna + lista z serwera); ich odpowiedzi nie trafiają do pomiarów.
- Ping jest pomijany z podanym powodem (brak radia, radio poza presetem, brak albo stary GPS, błąd GPS ponad limit,
  trwa logowanie); stojący telefon: ostatni dokładny odczyt przyjmowany do 2 minut. Próg ruchu uwzględnia błąd GPS,
  a po ruchu pingi wracają od razu. Odstęp nigdy nie jest krótszy niż ustawiony; odstępy 90 i 120 s.
- Dziennik sesji z filtrami (Wszystkie, Błędy, DISC, SRV, SYS), kopiowaniem i czyszczeniem.
- Serwer: po wygaśnięciu sesji ponowne logowanie i jedna powtórka paczki; komunikaty serwera w dzienniku;
  kolejka do 3000 próbek; tolerancja częstotliwości presetu ±1 kHz (serwer może ją nadpisać).
- Praca w tle na Androidzie: blokada uśpienia procesora na czas mapowania (pingi i GPS przy zgaszonym ekranie)
  i natywne piknięcie; pętla pingów i kolejka są dodatkowo popychane z każdego odczytu GPS.

### 0.32.0 — etap 3: region, konsola radia, kopia konfiguracji, iPhone
- Region (zasięg floodu): „O radiu” → Radio → Region pokazuje region ustawiony w radiu i pozwala go zmienić albo
  wyczyścić (klucz regionu liczony z nazwy, jak w repeaterach).
- Narzędzia → Konsola radia: polecenia tekstowe do połączonego radia (firmware 1.18+), z listą szybkich poleceń.
- Narzędzia → Kopia konfiguracji: zapis do pliku (kanały z kluczami — z ostrzeżeniem, kontakty, parametry radia,
  region, strefa, ustawienia aplikacji) i odczyt z pliku albo wklejonej treści. Przywracanie tylko dodaje brakujące
  rzeczy; kanały i parametry radia przechodzą przez ekran potwierdzenia z listą zmian.
- Dwie aplikacje na jednym radiu: aplikacja rozpoznaje odpowiedzi, o które nie pytała (np. druga aplikacja przez WiFi),
  i pokazuje ostrzeżenie — także w „O radiu” → Połączenie.
- iPhone: w powiadomieniu o wiadomości przyciski „Odpowiedz” (z polem tekstowym) i „Przeczytane”; licznik
  nieprzeczytanych na ikonie aplikacji.
- Telemetria samoczynna: odczyt, który kontakt przysłał sam (bez pytania), zapisuje się i pokazuje w oknie kontaktu.
- „O radiu”: osobna karta „Odebrane / Wysłane”.

### 0.31.0 — „O radiu” w nowym układzie
- „O radiu”: duża karta baterii z paskiem naładowania i jedno okno z kolorowymi ikonami i paskami — kontakty, kanały,
  w zasięgu, szum tła, pakiety na minutę z wykresem z ostatnich 10 minut, zajętość eteru, czas pracy.
- Strefa czasowa (UTC): wiersz w „O radiu” prowadzi do ustawienia; ustawienie w „Połączenie i bezpieczeństwo” jest
  teraz zawsze widoczne (gdy radio nie poda strefy — z wyjaśnieniem i próbą ustawienia z telefonu).
- Informacje o radiu: „Możliwości” rozbite na osobne wiersze (kontakty, kanały, moc maks.); długie wartości w wierszach
  nie rozjeżdżają układu.
- O aplikacji: usunięta informacja o aktualizacji IPA.

### 0.30.0 — strona „O radiu”, zegar repeatera
- Nowa strona „O radiu” (dotknij pierścienie na Pulpicie): stan na żywo (szum, pakiety/min, eter, czas działania,
  pakiety odebrane i wysłane), szybkie akcje (Advert, Restart, Wyłącz, Zmień), parametry radia, urządzenie, połączenie,
  pozycja i czas oraz skróty do ustawień. Zegar radia jest porównywany z telefonem; przy różnicy pojawia się „Ustaw”.
- Narzędzia: karta stanu radia przeniesiona na stronę „O radiu”.
- Moje repeatery: po zalogowaniu jako administrator aplikacja sprawdza zegar repeatera. Gdy różni się o ponad 3 minuty,
  pokazuje ostrzeżenie z przyciskiem „Synchronizuj zegar” (gdy się spieszy — podpowiedź o restarcie, bo zegara nie da
  się cofnąć zdalnie). Opcja „Synchronizuj zegar automatycznie po zalogowaniu” (domyślnie wyłączona).

### 0.29.0 — Narzędzia w grupach, Obserwator z animacją
- Narzędzia: lista w grupach z kolorowymi ikonami — Sieć na żywo, Moje urządzenia, Zasięg i teren, na końcu Logi.
- Obserwator: mapa od razu pokazuje wszystkie znane repeatery (kontakty radia i lista z serwera mapy), a pakiety
  usłyszane przez radio biegną po niej jako animacja (punkt i gasnący ślad). Stałą trasę widać tylko dla pakietu
  wybranego z listy. Kody z trasy dopasowywane są także do repeaterów z serwera.

### 0.28.1 — dźwięk i wibracja przy wiadomości
- Nowa wiadomość w niewyciszonej rozmowie (spoza archiwum) daje krótki dźwięk i wibrację, gdy aplikacja jest na ekranie.
  W tle sygnał daje powiadomienie telefonu; na iPhonie powiadomienie ma teraz domyślny dźwięk systemu.
  Ustawienia → Czaty → „Dźwięk i wibracja”: osobne przełączniki.

### 0.28.0 — widżety w nowym stylu, nazwa i zegar repeatera, poprawki ramek
- Widżety systemowe w stylu aplikacji. Android: półprzezroczyste tło (60%), przez które widać tapetę, przycisk Discovery
  i liczniki w pomarańczowym szkle. iPhone: grafitowe tło z gradientem, liczniki w pomarańczowym szkle; pierścienie, logo
  i liczniki oznaczone dla systemowego trybu przezroczystych / barwionych widżetów. Karta na ekranie blokady w graficie.
- Moje repeatery: „Zmień nazwę” (zdalne `set name` + advert) i szybki przycisk „Synchronizuj zegar” (`clock sync`);
  oba wymagają zalogowania jako administrator.
- Poprawki ramek: telemetria repeatera nie rysuje już drugiej ramki wychodzącej poza kartę; godzina w oknie opcji
  wiadomości mieści się w oknie; długie nazwy i wartości zawijają się zamiast wychodzić poza przyciski i wiersze.
- Nowy test przeglądu ramek (wszystkie ekrany i okna przy szerokości 360 i 390 px).

### 0.27.0 — karty węzłów, pomarańczowe szkło, skróty
- Węzły: nowa lista z kart — pełna nazwa (bez skracania), mała gwiazdka ulubionych przy nazwie, etykiety typu, kodu,
  trasy i SNR, czas ostatniego advertu. Dotknięcie karty: repeater otwiera ekran repeatera, kontakt i room — rozmowę.
  Akcje pod „⋯”: Trace / Napisz / Wejdź (zależnie od typu), ulubione, Znajdź trasę, telemetria, udostępnianie, usunięcie.
- Pomarańczowe elementy w szkle: przyciski główne, wysyłanie, liczniki wiadomości i aktywne filtry.
- Skróty na Pulpicie: większe szklane kafelki z kolorową ikoną nad nazwą.

### 0.26.0 — nowy wygląd (szkło), archiwum, próby wysyłki, Znajdź trasę, Obserwator
- Nowy wygląd: półprzezroczyste szkło kart, pasków i okien; okna od dołu „pływają” nad ekranem. Kolory akcentów
  i czcionki bez zmian. Ustawienia → Wygląd: tło Grafit (domyślne), Morski albo z telefonu — zdjęcie z galerii,
  a na Androidzie także tapeta telefonu; przyciemnienie tła z telefonu (domyślnie 40%).
- Archiwum rozmów: przytrzymaj rozmowę na liście → „Przenieś do archiwum”. Rozmowa znika z Czatów i nie wysyła
  powiadomień, wiadomości dalej się zapisują, a wiersz „Archiwum” pokazuje licznik nowych. W tym samym oknie
  wyciszenie i usunięcie rozmowy.
- Wiadomości prywatne: liczba prób do ustawienia (1–5, domyślnie 3), ostatnia próba floodem (kasuje zapisaną trasę),
  licznik „Próba 2 z 3” i przycisk „Anuluj” pod wiadomością; po anulowaniu „Wyślij ponownie”.
  Kanały: opcjonalne jedno ponowienie, gdy przez 10 s żaden repeater nie powtórzył wiadomości (domyślnie wyłączone).
- Kontakt („⋯”): telemetria zapisana w telefonie pokazuje się od razu, „Odśwież telemetrię z sieci” pyta kontakt.
- Kontakt → „Znajdź trasę”: trasa do kontaktu i powrotna z nazwami repeaterów, zapis trasy w radiu, podgląd na mapie.
- Narzędzia → Obserwator: pakiety usłyszane przez Twoje radio na żywo na mapie (adverty, kanały, prywatne, inne),
  filtr, pauza i szczegóły wybranego pakietu. Niejednoznaczny kod repeatera = linia przerywana (trasa przybliżona).
- Poprawka: potwierdzenie doręczenia nie gubi się, gdy radio powtórzy ten sam kod ACK po anulowanej próbie.

### 0.25.0 — konfiguracja z kodu QR
- Konfiguracja sieci jednym kodem: plik `setup/sf6.json` na stronie (kanały Public, #test, #bot, #sf6 i preset SF6), strona
  meshcoresouth.pl/meshspeed/setup/ z kodem QR i przyciskiem „Otwórz w MeshSpeed”. Aplikacja pokazuje listę zmian i zapisuje
  dopiero po potwierdzeniu; tylko dodaje brakujące kanały, nie zmienia nazwy węzła ani PIN-u. Bez radia zapamiętuje
  konfigurację i wraca do niej po połączeniu.
- Kanały w radiu → „Konfiguracja MeshCore Południe”, „Udostępnij moją konfigurację” (kod QR z wybranymi kanałami,
  kanały prywatne domyślnie odznaczone) i „Dodaj z linku”.
- Linki i kody QR w formacie oficjalnej aplikacji: `meshcore://channel/add…` i `meshcore://contact/add…` — dodawanie
  z linku oraz udostępnianie kanału, kontaktu i własnego kontaktu. Android otwiera takie linki w MeshSpeed.
- Opcje kanału („⋯”): udostępnianie, kopiowanie klucza, automatyczne kasowanie wiadomości starszych niż 7 / 30 / 90 dni.
- Okno kontaktu: trasa ostatniego advertu (z podglądem na mapie), udostępnianie kontaktu.
- Przycisk „moja pozycja” na mapie węzłów, w narzędziach LOS / Zasięg i na mapie trasy wiadomości.
- Firmware 1.17 i starszy: wiadomości z pustych miejsc na kanały nie tworzą już rozmowy „Kanał N”.
- Dodawanie kilku kanałów naraz jest szybsze (jeden odczyt listy zamiast dwóch na każdy kanał).

### 0.24.0
- Czaty: filtry „Nieprzeczytane” (z licznikiem) i „Ulubione”; przycisk „Nowa rozmowa” z wyszukiwaniem kontaktu albo kanału.
- Rozmowa: przy strzałce „wstecz” licznik innych rozmów z nieprzeczytanymi wiadomościami (bez wyciszonych).
- Ustawienia → Czaty: wyłącznik podglądu wiadomości na liście i wyłącznik otwierania rozmowy na najstarszej nieprzeczytanej.
- Opcje wiadomości: „Kopiuj trasę odwrotną” (gdy wiadomość ma trasę).
- Węzły: „⋯” przy zapisanym kontakcie — dane kontaktu, „Zapomnij ostatni advert”, usunięcie z kontaktów radia.
- Ustawienia radia: „Wyłącz radio” i strefa czasowa zegara radia (firmware MeshCore 1.18+).

### 0.23.4
- Opcje wiadomości po przytrzymaniu: okno nie reaguje, dopóki nie puścisz palca, i nie zaznacza się w nim tekst.
- Krótka wibracja („klik”) przy otwarciu opcji — na iPhonie przez Taptic Engine, na Androidzie systemowa.

### 0.23.3 — praca w tle na Androidzie
- Android: aplikacja nie pozwala już systemowi uśpić swojej części odbierającej wiadomości, gdy nie jest na ekranie —
  powiadomienia o nowych wiadomościach mają przychodzić także w tle, a nie dopiero po otwarciu aplikacji.
- Ustawienia → Czaty → „Praca w tle”: pokazuje, czy system ogranicza aplikację (optymalizacja baterii), i pozwala
  to wyłączyć; przy pierwszym połączeniu radia aplikacja sama o to zapyta.

### 0.23.2
- Opcje wiadomości otwierają się po przytrzymaniu palcem, a nie po dotknięciu. Działa to też na wiadomości, która
  jest samym linkiem; krótkie dotknięcie linku nadal otwiera stronę.

### 0.23.1 — odpowiedzi CLI
- Odpowiedzi repeatera w CLI i w „Filtr pakietów” nie gubią się już, gdy radio nie zgłosi nowej wiadomości:
  aplikacja sama dopytuje radio 3, 8 i 15 s po wysłaniu komendy, a zawieszone pobieranie wiadomości wznawia się
  po 30 s.
- „Filtr pakietów” wysyła o jedną komendę mniej przy wczytywaniu.

### 0.23.0 — filtr pakietów z forka
- Repeater → „Filtr pakietów” pod firmware „Repeater SF6 + filtr” (fork jhuebert z naszymi ustawieniami SF6, w testach):
  włącz/wyłącz filtr, limit advertów, lista reguł z liczbą trafień, włączanie/wyłączanie i usuwanie reguł, kreator
  reguł (nick bota na kanale, cały kanał, treść, własne warunki, tryb próbny), zablokowane klucze (kontakt z listy
  albo klucz hex, opcjonalnie wiadomości prywatne) i kanały odczytywane przez filtr.

### 0.22.0 — filtr nadawców w repeaterze
- Repeater → „Filtr nadawców” (dla firmware „Repeater + filtr” z flashera meshcoresouth.pl, wymaga logowania admina):
  włączanie/wyłączanie, lista reguł (nazwa albo początek klucza; *bot* = zawiera, bot* = zaczyna się), dodawanie
  z podpowiedzią nazw z kontaktów, usuwanie, kanały odczytywane przez filtr (Public + #kanały), wiadomości prywatne
  (opcjonalnie) i liczniki zablokowanych pakietów. Repeater bez filtra pokazuje informację, skąd wziąć firmware.

### 0.21.3
- iPhone: jedna karta „połączony z radiem” na ekranie blokady zamiast stosu kart. Przy rozłączeniu (np. przełączenie
  na aplikację Mapper SF6, która przejmuje radio) karta przechodzi w „rozłączono” i znika po 5 minutach; po ponownym
  połączeniu ta sama karta wraca do „połączono”. Zdublowane i stare karty są usuwane od razu.

### 0.21.2
- Adresy stron w wiadomościach (http://, https://, www.) są linkami — dotknięcie otwiera je w przeglądarce.

### 0.21.1
- Wykrywanie starego parowania Bluetooth (typowe po wgraniu firmware): gdy radio jest połączone, ale nie odpowiada na
  powitanie, nie oddaje wiadomości albo system zgłosi błąd parowania, aplikacja pokazuje okno z wyjaśnieniem.
  Android: „Sparuj ponownie” usuwa stare parowanie i łączy od nowa (albo otwiera ustawienia Bluetooth);
  iPhone: instrukcja „Zapomnij to urządzenie”.
- Synchronizacja wiadomości pomija ramki danych binarnych z kanału zamiast czekać na limit czasu.

### 0.21.0 — WiFi
- Połączenie z radiem przez WiFi (aplikacje na telefon; firmware MeshCore 1.18+ na płytce z WiFi): na ekranie
  „Połącz radio” sekcja WiFi z zapamiętanymi radiami i „Połącz przez WiFi (adres IP)”, port domyślnie 5000.
- Ustawienia → WiFi radia: włączenie WiFi, nazwa i hasło sieci, stan połączenia i adres IP odczytany z radia
  (zapisywany do listy radiów WiFi), „Zapisz i zrestartuj”, „Wyczyść sieć”.
- Lista radiów WiFi nie sprawdza dostępności w tle — radio przyjmuje jedno połączenie WiFi, więc próba rozłączałaby
  inną aplikację.

### 0.20.6
- Pytania do radia idą po kolei (jedno naraz) — odpowiedzi OK/ERR z innego pytania nie mogą już przerwać ani
  przesunąć odczytu kanałów.
- Lista kanałów jest podmieniana dopiero po pełnym, udanym odczycie; nieudany odczyt jest powtarzany i nie ukrywa kanałów.
- Dodawanie kanału sprawdza w radiu, czy miejsce jest naprawdę wolne; usuwanie sprawdza, czy w miejscu jest ten kanał —
  aplikacja nie nadpisze ani nie usunie innego kanału przy nieaktualnej liście.

### 0.20.5
- Poprawka: kanały mogły się przesunąć względem miejsc w radiu (wiadomości trafiały do innego kanału), gdy dwa
  odczyty listy kanałów nałożyły się na siebie albo odpowiedź radia przyszła spóźniona. Teraz odczyty idą po kolei,
  a każda odpowiedź jest sprawdzana po numerze miejsca.
- Ustawienia → Czaty → „Wyczyść historię kanałów” — usuwa z telefonu pomieszaną historię kanałów (kanały w radiu zostają).

### 0.20.4
- Szybkie wiadomości: w trybie „Edytuj” dotknięcie szablonu pozwala zmienić jego treść, „‹” przesuwa go wcześniej, × usuwa.
- Podpowiedzi @nick: po wpisaniu „@” nad polem wiadomości pojawiają się nicki — najpierw nadawcy z tej rozmowy,
  potem kontakty radia i companiony usłyszane z advertów; wybór wstawia „@[nick] ”.

### 0.20.3
- Mapa węzłów: od przybliżenia 13 podpisy mają też companiony i czujniki (zapisane i usłyszane z advertów);
  repeatery i roomy — jak dotąd od przybliżenia 10.

### 0.20.2
- Kanały przy kilku radiach: rozmowa kanału jest teraz przypisana do klucza kanału, a nie do numeru miejsca w radiu.
  Dwa companiony z kanałami w innej kolejności nie zamieniają już nazw ani historii. Stare rozmowy „kanał nr N”
  przechodzą przy pierwszym połączeniu do kanału, który jest pod tym numerem w podłączonym radiu.
- Wiadomości z duplikatu kanału trafiają do tej samej rozmowy; usunięcie duplikatu nie kasuje historii.

### 0.20.1
- „Napisz prywatnie” w opcjach wiadomości na kanale: kontakt z radia otwiera rozmowę od razu; węzeł znany tylko
  z advertu jest dodawany do kontaktów jednym dotknięciem (przy kilku węzłach o tym samym nicku — wybór z czasem i
  SNR advertu); bez advertu — prośba na kanale „@[nick] wyślij advert, chcę napisać prywatnie” albo samo czekanie
  (do 24 h): gdy advert przyjdzie, kontakt jest dodawany i przychodzi powiadomienie.

### 0.20.0
- Widżety systemowe (bez Mappera): bateria radia, węzły w zasięgu, nowe wiadomości, ostatnie rozmowy.
- Android: widżety na ekranie głównym — mały (bateria, zasięg), średni (radio, nowe wiadomości, przyciski
  Discovery / Advert / Czaty działające bez otwierania aplikacji), duży (4 ostatnie rozmowy); rozbudowane stałe
  powiadomienie z przyciskami Discovery, Wyślij advert (flood), Rozłącz, a na Androidzie 16 znacznik „72% · 16”
  na pasku stanu (Live Update); kafelki szybkich ustawień MeshSpeed i Discovery; skróty z ikony aplikacji
  (Discovery, Wyślij advert, Czaty, Moje repeatery). Dotknięcie powiadomienia o wiadomości otwiera rozmowę.
- iPhone: karta „połączony z radiem” na ekranie blokady i w Dynamic Island (iOS 16.2+) z przyciskami Czaty i
  Discovery; widżety na ekranie głównym (mały, średni, duży z rozmowami) i na ekranie blokady (bateria, zasięg,
  wiadomości) — widżety wymagają App Group po podpisaniu. Linki meshspeed://… otwierają ekrany aplikacji.

### 0.19.3
- Rozmowa z nieprzeczytanymi wiadomościami otwiera się od najstarszej nieprzeczytanej, z paskiem „Nowe wiadomości (N)”;
  bez nieprzeczytanych — jak dotąd na dole.

### 0.19.2
- Wyciszanie rozmów: dzwonek w nagłówku rozmowy (kanały, prywatne, roomy) — bez powiadomień na telefonie i w Android Auto;
  na liście czatów ikona 🔕 i szary licznik nieprzeczytanych. Ustawienie zapamiętane na telefonie.

### 0.19.1
- Usuwanie rozmów: ikona kosza w otwartej rozmowie albo przytrzymanie rozmowy na liście. Kanał (także prywatny) — usuwany
  z radia razem z historią; rozmowa prywatna / room — historia usuwana z telefonu (kontakt w radiu zostaje).
- Pobieranie wiadomości zapamiętanych w radiu: bez limitu 200, dłuższe czekanie na radio, ponawianie po 5/15/45 s, gdy radio
  nie odpowie, drugi przebieg 8 s po połączeniu i kontrola co 2 min — wcześniej po jednym nieudanym podejściu wiadomości
  czekały w radiu do następnej nowej wiadomości.

### 0.19.0 — kanały
- Naprawione zdublowane kanały na liście czatów: kanały wczytywane z radia od nowa przy każdym połączeniu; rozmowy kanałów,
  których w radiu już nie ma (usunięte, przeniesione na inny numer, inne radio), są ukryte (historia zostaje w telefonie).
- Nowy ekran „Kanały w radiu” (ikona # w Czatach): lista z numerem miejsca i typem, oznaczenie duplikatów (ten sam klucz
  w dwóch miejscach), usuwanie kanału (z historią), dodawanie: #hashtag (klucz z nazwy, SHA-256), prywatny (losowy klucz,
  kopiowanie klucza do przekazania), Public. Blokada dodania kanału, który już jest w radiu.

### 0.18.4
- Mapper: przełącznik kratek działa także w trakcie mapowania — włączony pokazuje wszystkie kratki z bazy razem z kratkami sesji.
  Start mapowania sam go wyłącza (tylko sesja), zatrzymanie sam włącza.

### 0.18.3
- Mapper: progi jak w Mapperze SF6 — przy ustawieniu „co 20 s”: do 50 km/h co 20 s, 51–70 km/h co 15 s, powyżej 70 km/h co 10 s;
  pozostałe interwały (30–60 s) stałe. Usunięta opcja „auto” z 0.18.2.

### 0.18.2
- Mapper: interwał „auto (prędkość)” (domyślny) — od 60 km/h co 20 s, 30–60 km/h co 30 s, 10–30 km/h co 40 s, poniżej co 60 s;
  prędkość z GPS (albo z kolejnych odczytów), widoczna w panelu i w linii stanu. Stałe interwały 20–60 s bez zmian.
- Śledzenie pozycji uwzględnia panel „Ostatnie pingi”: kropka GPS jest w środku widocznej części mapy (także po rozwinięciu panelu).
- Panel: teksty wyrównane do lewej.

### 0.18.1
- iOS: powiadomienia o nowych wiadomościach (@capacitor/local-notifications) — jedno na rozmowę, dotknięcie otwiera rozmowę,
  znikają po otwarciu rozmowy; zakres w Ustawienia → Czaty (wszystkie / prywatne i wzmianki / żadne).

### 0.18.0 — Android Auto (Android)
- Android Auto (Car App Library, kategoria POI): ekran główny z listą (wiersz Mappera + ostatnio usłyszane repeatery)
  i mapą z punktami, Discovery (oczekiwanie, wynik z mapą), szczegóły repeatera (Discovery, Nawiguj),
  Mapper (start, zatrzymanie dwoma dotknięciami, ostatnie pingi). Stan z aplikacji co ≤ 2 s, ekrany odświeżane co ≥ 4 s.
- Powiadomienia o wiadomościach (MessagingStyle) z odpowiedzią i „przeczytane” — działają na telefonie i w Android Auto
  (czytanie i odpowiedź głosem). Ustawienia → Czaty: wszystkie / prywatne i wzmianki / żadne.
- Stałe powiadomienie „MeshSpeed połączony z radiem” (usługa pierwszoplanowa), gdy radio jest połączone.
- Wymaga w Android Auto: Ustawienia → 10× „Wersja” → ⋮ Ustawienia dewelopera → „Nieznane źródła”.

### 0.17.4
- Mapper: naprawione — podczas mapowania (zwłaszcza przy wyłączonych kratkach) nie rysowały się kratki z bieżącej sesji.
- Panel „Ostatnie pingi” zwinięty: każdy repeater z ostatniego pingu w osobnym wierszu (nazwa, SNR, odległość), najwyżej 3 + „więcej”.

### 0.17.3
- LOS do repeatera i Zasięg LOS: przełączniki warstw — punkty repeaterów i nazwy repeaterów (wybrany repeater zawsze widoczny).

### 0.17.2
- LOS do repeatera i Zasięg LOS: chowanie panelu pod mapą (mapa na cały ekran, w pasku krótkie podsumowanie), przyciski przybliżania +/−.

### 0.17.1
- Android: przycisk Wstecz (wtyczka @capacitor/app) — zamyka otwarte okno, wraca do poprzedniego ekranu, z zakładek wraca
  na Pulpit; na Pulpicie drugie naciśnięcie w ciągu 2 s chowa aplikację w tle (radio i mapowanie działają dalej).

### 0.17.0
- Android: sprawdzanie nowej wersji APK (meshspeed/apk/index.php?json=1) przy starcie i co 6 h; pasek „Dostępna nowa
  wersja X · Pobierz” (pobranie w przeglądarce telefonu, instalacja na obecną wersję). Ustawienia → O aplikacji:
  najnowsza wersja na serwerze, „Sprawdź aktualizację”, „Strona z wersjami APK”.

### 0.16.1
- Logowanie do repeatera zawsze floodem (przed logowaniem kasowana zapisana trasa); przycisk „Resetuj ścieżkę” w szczegółach repeatera.
- Sąsiedzi repeatera: sortowanie po SNR, czasie albo nazwie (także w widżecie Sąsiedzi).

### 0.16.0
- Mapper: panel „Ostatnie pingi” nad mapą (jak w Mapperze SF6, w stylu MeshSpeed; zawsze, zwijany): stan i odliczanie,
  ostatnie pingi z godziną, numerem i liczbą RPT; przy repeaterze nazwa, kody, SNR u nas (kolor), odległość, SNR u rpt.
- Kratki: podczas mapowania tylko z bieżącej sesji, po zatrzymaniu znowu wszystkie z bazy (przełącznik kratek działa po zatrzymaniu).
- Czat: „Wyślij ponownie” dla wiadomości niedoręczonej (albo na kanale bez żadnego powtórzenia po 15 s);
  pod taką wiadomością podpowiedź „dotknij, by wysłać ponownie”.

### 0.15.0 — widżety ½
- Widżety w wersji ½ mają własny, kompaktowy wygląd: Stan radia jako lista z małymi pierścieniami, Skróty same ikony,
  Rozmowy bez awatarów, Ostatni advert w pionie, węższe listy repeaterów, sąsiadów i Discovery.
- Widżet ½ bez pary obok (sam w wierszu) rozciąga się na całą szerokość — w „Dostosuj” widać to przy widżecie.
- Szybka wiadomość i Log odbioru tylko na całą szerokość (za mało miejsca w ½).
- Log odbioru na Pulpicie z nazwami typów pakietów (MSG, ADV, GRP…).

### 0.14.0
- Ustawienia w układzie jak w CAIRN: karta Połączenia (radio, stan, Bluetooth), TO RADIO (Radio z presetem, Lokalizacja
  i udostępnianie, Bateria, Węzły i auto-dodawanie, Połączenie i bezpieczeństwo, Informacje i firmware), APLIKACJA
  (Czaty, Narzędzia i widmo, Moje repeatery, Pulpit). Nowe ekrany Połączenia (Połącz/Rozłącz, Informacje,
  „Łącz przy uruchomieniu”, Zapomnij radio, plus = parowanie) i Bateria.
- Pulpit bez radia: duża karta „Brak połączonego radia” z przyciskiem „Połącz urządzenie”.
- Mapper: belka stanu nad mapą (zawsze): odliczanie do pingu, stan, wynik ostatniego pingu; wynik zniknął z dolnego panelu.
  Kratki wyłączone = tylko kratki z pingów bieżącej sesji. Mapa startuje z pozycji GPS telefonu.
- „Ty” na mapach (węzły, LOS, zasięg, trasa, mini mapa) z GPS telefonu, a gdy go brak — z radia.
- LOS i Zasięg: większe pole dotyku przy repeaterach.

### 0.13.0 — wszystkie ustawienia radia
- Ustawienia → RADIO: Nazwa i radio, Lokalizacja i telemetria, Połączenie i bezpieczeństwo, Informacje o radiu.
- Lokalizacja i telemetria: pozycja w advercie (udostępniaj / nie), GPS radia wł./wył., pozycja ręczna (współrzędne
  albo z telefonu), kto odczyta telemetrię: bateria, pozycja, czujniki (nikt / kontakty z uprawnieniem / wszyscy).
- Połączenie i bezpieczeństwo: PIN Bluetooth (6 cyfr albo domyślny), dodatkowe potwierdzenia ACK, czas radia z telefonu,
  restart radia, przywrócenie ustawień fabrycznych (podwójne potwierdzenie, wpisanie RESET).
- Informacje: nazwa, urządzenie, firmware, klucz publiczny (kopiuj), pamięć, możliwości, czas pracy, bateria.

### 0.12.0 — nazwa i ustawienia radia
- Pulpit: za nickiem skrót ustawień radia (częstotliwość · SF · szerokość pasma) i stan GPS: fix / brak fix / wył. / bez GPS.
- Dotknięcie nicka (albo Ustawienia → „Zmień nazwę i ustawienia radia”) otwiera „Nazwa i radio”: nick, preset
  (SF6 — MeshCore Płd. domyślny / Własne), częstotliwość, szerokość pasma, SF, CR, moc, hash ścieżki, strojenie;
  zapis do radia (CMD 8, 11, 12, 61, 21).
- Zmiana SF6 → SF8: okno „Czy jesteś Misjonarzem SF8?” — Tak: SF zostaje SF6, Nie: SF zmienione na SF8.

### 0.11.2
- Narzędzia: usunięty kafel „Telemetria” (to samo co Moje repeatery); kafel Moje repeatery opisany jako status, telemetria, sąsiedzi, CLI.

### 0.11.1
- Po wejściu na Mapper (z połączonym companionem) aplikacja raz na połączenie pyta radio o dane do zrzutu;
  przy firmware companion+mapper z punktami w pamięci wyskakuje okno „Zrzuć i wyślij teraz / Później”.
- Punkty z trackera w formacie aktualnego api.php Mappera SF6: src = 't' (limit wieku 365 dni), ivl, sats, lim.

### 0.11.0 — zrzut z trackera
- Mapper → „Zrzut danych z trackera” (też w Narzędziach): połączenie z trackerem SF6 Mapper (Wio L1 / T-Echo,
  firmware aventurovan/meshcore-sf6-mapper-firmware) albo sprawdzenie, czy połączone radio ma firmware companion+mapper.
- Stan trackera: punkty do wysłania, wszystkie, pamięć, bateria, GPS, interwał, nazwa, firmware, ostatni zrzut.
- Zrzut wg PROTOCOL.md (wersja 4): logowanie do Mappera kluczem trackera (nick = nazwa trackera), paczki po 200 punktów,
  zapis na serwerze, dopiero potem ACK — tracker usuwa tylko zapisane punkty. Stały uid punktu (klucz + numer) chroni przed duplikatami.
- Włączanie / wyłączanie mapowania i interwał 20–60 s w trackerze; „Wróć do radia” łączy z powrotem zapamiętany companion.

### 0.10.4
- Czat: bez dolnego menu w otwartej rozmowie.
- Mapper: przełączniki warstw jako ikony (kratki pomiarów, repeatery); nowa warstwa repeaterów (baza MeshCore Płd.
  + kontakty radia, nazwy od przybliżenia 11), nad kratkami i pod kropką GPS.

### 0.10.3
- iOS: ponowne łączenie z zapamiętanym radiem (najpierw pytanie systemu o znane urządzenie, potem krótkie skanowanie) —
  naprawia błąd „Device not found” po uruchomieniu aplikacji.

### 0.10.2
- „Węzły w zasięgu”: liczone też z odpowiedzi na Discovery (narzędzie, Mapper, automatyczne po połączeniu);
  okno czasu 10 / 30 / 60 min w Ustawieniach → Narzędzia, widoczne pod pierścieniem.
- Discovery automatycznie 3 s po połączeniu radia (do wyłączenia w Ustawieniach → Narzędzia).

### 0.10.1
- Odczyt repeaterów po kolei (nigdy równolegle), każde zapytanie floodem: przed odczytem kasowana jest zapisana trasa
  (CMD_RESET_PATH), odpowiedź ustala aktualną. Najwyżej jedna powtórka przy braku odpowiedzi.
- Widżety repeaterów pokazują datę i godzinę odczytu przy każdym repeaterze; przy braku odpowiedzi — kiedy
  i z jakiego dnia są ostatnie dane. Alarm „nie odpowiada” z liczbą prób.

### 0.10.0 — pulpit z widżetami
- Pulpit z widżetami: jeden układ startowy (jak dotąd: Stan radia, Skróty, Ostatnie rozmowy, Ostatni advert),
  ołówek „Dostosuj pulpit”: kolejność, szerokość (cały / ½), usuwanie, dodawanie z katalogu, przywrócenie startowego.
- Widżety dla każdego: Mini mapa, Szybka wiadomość, Mapper (start/stop), Nowe węzły.
- Widżety dla repeaterów: Moje repeatery, Alarmy (brak odpowiedzi, niska bateria < 3,6 V, restart, błędy), Kanał,
  Sąsiedzi i Telemetria wybranego repeatera, Ostatnie Discovery, Log odbioru.
- Odczyt repeaterów raz na dobę automatycznie (po połączeniu radia, logowanie zapisanym hasłem) albo ręcznie strzałką;
  ostatnie odczyty zapamiętane na telefonie.

### 0.9.1
- Usłyszane: także węzły, które odpowiedziały na Discovery (narzędzie i Mapper), z nazwą i pozycją z bazy MeshCore Płd.;
  wpis z discovery zastępuje pełny advert, gdy tylko go usłyszymy (wtedy można dodać węzeł do radia).
- Mapa węzłów: przełączniki warstw Kontakty / Usłyszane / Baza MeshCore Płd.; usłyszane z pomarańczową przerywaną otoczką.
- Automatyczne usuwanie: także po 120, 180 i 365 dniach bez advertu.
- Mapper: zawsze śledzi pozycję (po przesunięciu palcem wraca po 15 s), start z przybliżeniem 14, przycisk Kratki wł./wył.,
  kropka GPS zawsze nad kratkami.
- Pulpit: skrót „Mapa” (mapa węzłów) zamiast „Szybkie”.

### 0.9.0
- Narzędzie „LOS do repeatera”: wybór repeatera (wyszukiwanie albo dotknięcie na mapie), każdy dotknięty punkt
  (albo wpisane współrzędne) dostaje linię do repeatera w kolorze oceny i profil terenu ze strefą Fresnela.
- Narzędzie „Zasięg LOS”: z repeatera (dotknięcie na mapie), z dowolnego punktu albo ze współrzędnych; wysokości anten
  i promień 10–80 km; obszar widoczności, najdalszy punkt, % widocznego obszaru, najbliższa przeszkoda.
  Silnik jak w Mapperze SF6 (teren Terrarium, K = 4/3, Fresnel), z gęstszym doborem kafelków terenu.
- Mapper: mapa śledzi pozycję (także przed startem; przycisk „Śledź mnie” po przesunięciu mapy), wybór GPS telefonu
  albo radia, linie do repeaterów jasne przerywane, mapa zawsze ciemna.
- Czat: dolne menu widoczne także w rozmowie.

### 0.8.0
- Mapper: pomiary z bazy Mappera SF6 jako kratki sześciokątne (stała siatka, rozmiar wg przybliżenia, kolor = najlepszy SNR
  w skali −8…12 dB, same braki — szare), razem z pingami bieżącej sesji; kliknięcie kratki — podsumowanie.
  Przełącznik mapy jasna / ciemna. Bez legendy na mapie; czytelniejsza czcionka linii konta i serwera.
- Mapa węzłów: nazwy repeaterów i roomów przy punktach (od przybliżenia 10).
- Ikona ustawień w prawym górnym rogu ekranów Czaty i Narzędzia.
- Nowe Ustawienia → Narzędzia: kto odpowiada na Discovery, odczyt szumu co 2/5/10 s, domyślny zakres Widma,
  liczba wierszy logu odbioru.

### 0.7.1
- Ciemne mapy na kafelkach OpenStreetMap z filtrem przyciemniającym (jak w Mapperze SF6) — CARTO wymaga teraz klucza.

### 0.7.0 — poprawki po pierwszych testach
- Mapy w ciemnej wersji: trasa wiadomości, Mapper, mapa węzłów.
- Węzły: zakładki „Zapisane” (kontakty w radiu) i „Usłyszane” (adverty węzłów spoza kontaktów, z przyciskiem „Dodaj”),
  ulubione z radia na górze listy z gwiazdką do przełączania, filtry, widok Lista / Mapa.
- Mapa węzłów: kontakty radia (kolor wg typu, ulubione z żółtą obwódką), usłyszane adverty i repeatery z bazy
  MeshCore Południe (te same dane co nodes.json, przez serwer Mappera).
- Ustawienia → Węzły i auto-dodawanie: tryb dodawania w radiu (wszystkie / wybrane typy / ręcznie), nadpisywanie
  najstarszych, automatyczne usuwanie starych węzłów (7–90 dni, bez ulubionych), usuwanie niefaworyzowanych / wszystkich.
- Sąsiedzi repeatera: pobierani stronami — pełna lista zamiast pierwszych 14.
- Naprawione ściskanie kart w Ustawieniach i innych przewijanych ekranach (np. ukryty „Zapomnij radio”).

### 0.6.0 — etap 4 (Mapper SF6)
- Mapper SF6 wbudowany w aplikację: mapa (OpenStreetMap) z Twoją pozycją, punktami pingów (kolor = najlepszy SNR,
  brak odpowiedzi osobnym kolorem) i liniami do repeaterów z ostatniego pingu.
- Działa tylko przy presecie SF6 (869,618 MHz · 62,5 kHz · SF6 · hash 2 B; CR pomijane) — preset pobierany z serwera.
- Zapis do tej samej bazy co Mapper SF6: konto = klucz publiczny radia, logowanie podpisem wyzwania, nick = nazwa radia.
- Ping discovery co 20/30/40/50/60 s, auto-pauza po 4 pingach w jednym miejscu (wznowienie po > 25 m),
  brak odpowiedzi zapisywany zawsze, kolejka offline (wysyłka co 15 s i po powrocie sieci), STOP z potwierdzeniem.
- GPS: w aplikacji wtyczka GPS w tle (powiadomienie „MeshSpeed mapuje zasięg SF6”), ekran nie gaśnie podczas mapowania;
  w wersji WWW — lokalizacja przeglądarki i blokada wygaszania ekranu.

### 0.5.0 — etap 3 (Moje repeatery)
- Moje repeatery: lista zapisanych repeaterów i roomów (bateria, czas pracy, rola), dodawanie z kontaktów radia.
- Szczegóły repeatera: logowanie (administrator / gość), automatyczne logowanie zapisanym hasłem, status
  (bateria, czas pracy, szum, pakiety, kolejka, SNR, czas nadawania, błędy), sąsiedzi z SNR i czasem,
  telemetria (napięcie, temperatura, wilgotność i inne czujniki), Wyślij advert, Restart.
- Zdalne CLI z gotowymi poleceniami (get radio, get name, ver, clock…) i historią odpowiedzi.
- Hasła repeaterów i roomów w bezpiecznym magazynie telefonu (iOS: pęk kluczy, Android: Keystore);
  hasła roomów z 0.3.0 przenoszone automatycznie. W wersji WWW — pamięć przeglądarki.
- Repeatery na liście Węzłów otwierają szczegóły; kafle Moje repeatery i Telemetria w Narzędziach.

### 0.4.0 — etap 2 (narzędzia)
- Narzędzia: stan radia (bateria, szum, pakiety/min, modulacja, firmware, węzły w zasięgu), kafle narzędzi
  i log odbioru na żywo.
- Discovery: zapytanie zero-hop, odpowiedzi repeaterów i roomów na bieżąco — SNR u nas i u nich, RSSI,
  odległość, historia ostatnich prób.
- Trace: budowanie trasy z repeaterów (wyszukiwanie, „w zasięgu” na górze), pakiet tam i z powrotem,
  SNR każdego hopu i czas powrotu; przycisk „Trace” przy repeaterze na liście Węzłów.
- Widmo: stan kanału, ostatni RSSI, szum, zajętość eteru, pakiety/min, wykres szumu i pakietów
  (1 min / 10 min / 1 h) z kolorami typów, lista ruchu; szum odczytywany co 2 s na ekranach narzędzi.

### 0.3.0 — etap 1, część 2
- Po dotknięciu wiadomości: reakcje (wysyłane jako „@[nadawca] emoji”), szczegóły (hopy, SNR, hash ścieżki, ×odebrano,
  czas wysłania i dotarcia), Wspomnij, Wyślij DM, Kopiuj, Przekaż dalej, Zablokuj / Odblokuj nadawcę.
- Trasa wiadomości na mapie (OpenStreetMap): nadawca, repeatery z kontaktów z pozycją, Ty; przy kilku repeaterach
  z tym samym kodem — na mapie wszystkie możliwości, na liście „wybrano najbliższy na trasie”; odległości odcinków.
- Szybkie wiadomości w rozmowie: własne szablony (dodawanie, usuwanie) i „Wstaw moją pozycję”.
- Roomy: logowanie hasłem (puste = gość), zapamiętane hasło, pobranie wiadomości po zalogowaniu.
- Wersja WWW aplikacji na `meshcoresouth.pl/meshspeed/` (Chrome / Edge z Web Bluetooth).

### 0.2.0 — etap 1, część 1 (czat i węzły)
- Kanały z radia (Public, hashtagi, prywatne), wiadomości prywatne i z roomów; pobieranie wiadomości z radia
  od razu po powiadomieniu.
- Historia wiadomości na telefonie (lokalna baza w aplikacji), licznik nieprzeczytanych, filtry Wszystkie / Kanały /
  Prywatne / Roomy, trzy ostatnie rozmowy na Pulpicie.
- Rozmowa: dymki z nadawcą, wyróżnione @wzmianki, licznik bajtów (limit pakietu), wysyłka Enterem.
- Pod wiadomością: godzina, liczba hopów, trasa (kody repeaterów), ile razy odebrano (×N), SNR — z logu odbioru radia.
  Własne wiadomości: na kanale „Powtórzone ×N” (ile powtórzeń repeaterów usłyszano), prywatne „Doręczono · czas”
  z potwierdzeniem odbiorcy i do 3 prób.
- Ustawienia → Czaty: włączanie i wyłączanie tych informacji z podglądem.
- Węzły: lista kontaktów z radia z kodem, typem, ostatnim advertem, trasą i znacznikiem „w zasięgu”, wyszukiwanie,
  filtry, „Napisz” dla companionów i roomów.

### 0.1.0 — etap 0
- Parowanie: lista radiów MeshCore znalezionych przez Bluetooth (z siłą sygnału), opcja „Pokaż wszystkie urządzenia”.
- Automatyczne łączenie z ostatnim radiem po uruchomieniu i ponowne łączenie po zerwaniu.
- Pulpit: nazwa węzła ze stanem GPS, bateria, kontakty (zajęte z dostępnych miejsc), węzły w zasięgu teraz,
  skróty, ostatnio usłyszany advert (kod, nazwa, typ, hopy, SNR, odległość i kierunek).
- Advert zero-hop i flood ze skrótu na Pulpicie.
- Ustawienia: dane radia, rozłączanie, „Zapomnij radio”, wersja aplikacji.
- Ustawienie czasu w radiu z telefonu przy połączeniu.
