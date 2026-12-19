"""(1.6.1) Airlines: ICAO designator (the callsign's first three letters), two-character code for the logo, name.

The code is the one whose logo fits, so an airline flying in its parent's colours has the parent's (easyJet Europe: U2).
Checked by hand against public code lists and the logos themselves.
"""

_TEXT = """
AAL AA American Airlines
AAR OZ Asiana Airlines
AAW 8U Afriqiyah Airways
AAY G4 Allegiant Air
ABD CC Air Atlanta Icelandic
ABL BX Air Busan
ABN ZB Air Albania
ABQ PA airblue
ABR 5O ASL Airlines Ireland
ABW RU AirBridgeCargo
ABX GB ABX Air
ABY G9 Air Arabia
ACA AC Air Canada
ACI SB Aircalin
ACN AD Azul Conecta
ACY G6 Fly Arna
ADO HD Air Do
ADY G9 Air Arabia Abu Dhabi
AEA UX Air Europa
AEE A3 Aegean Airlines
AFG FG Ariana Afghan Airlines
AFL SU Aeroflot
AFR AF Air France
AFW AW Africa World Airlines
AHK CX Air Hong Kong
AHY J2 Azerbaijan Airlines
AIC AI Air India
AIE 3H Air Inuit
AIH KJ Air Incheon
AIQ FD Thai AirAsia
AIZ IZ Arkia
AJT M6 Amerijet International
AJX NQ Air Japan
AKJ QP Akasa Air
AKX NH ANA Wings
ALK UL SriLankan Airlines
AMC KM KM Malta Airlines
AMU NX Air Macau
AMW 6A Armenia Airways
AMX AM Aeromexico
ANA NH All Nippon Airways
ANE YW Air Nostrum
ANG PX Air Niugini
ANK KA Aero Nomad Airlines
ANO TL Airnorth
ANT 4N Air North
ANZ NZ Air New Zealand
APG Z2 Philippines AirAsia
APJ MM Peach
APK P4 Air Peace
APZ YP Air Premia
ARA W3 Arik Air
ARE LA LATAM Colombia
ARG AR Aerolineas Argentinas
ART 6Y SmartLynx Airlines Estonia
ARU AG Aruba Airlines
ASA AS Alaska Airlines
ASH YV Mesa Airlines
ASL JU Air Serbia
ASQ EV ExpressJet
ASV RS Air Seoul
ATC TC Air Tanzania
ATN 8C Air Transport International
AUA OS Austrian Airlines
AUI PS Ukraine International
AUL 5N Smartavia
AUR GR Aurigny
AUT AU Austral Lineas Aereas
AVA AV Avianca
AVN NF Air Vanuatu
AWC ZT Titan Airways
AWG A2 Animawings
AWI ZW Air Wisconsin
AWQ QZ Indonesia AirAsia
AWU 7E Sylt Air GmbH
AXB IX Air India Express
AXE ED AirExplore
AXM AK AirAsia
AYN FS FlyArystan
AZG 7L Silk Way West Airlines
AZN Z8 Amaszonas
AZO A4 Azimuth
AZQ 7L Silk Way Airlines
AZU AD Azul
AZV ZF Azur Air
AZW UM Air Zimbabwe
BAV QH Bamboo Airways
BAW BA British Airways
BBC BG Biman Bangladesh Airlines
BBW BO BB Airways
BCI SI Blue Islands
BCS ES European Air Transport (DHL)
BCY WX CityJet
BDR J4 Badr Airlines
BEL SN Brussels Airlines
BGH 8H BH Air
BHA U4 Buddha Air
BHS UP Bahamasair
BKP PG Bangkok Airways
BLA 0B Blue Air
BLF KF Blue1
BLS JV Bearskin Airlines
BLX 6B TUI fly Nordic
BMA 2T BermudAir
BMJ CH Bemidji Airlines
BMR BM BMI regional
BOT BP Air Botswana
BOV OB Boliviana de Aviación
BOX 3S AeroLogic
BRG 8E Bering Air
BRQ UZ Buraq Air
BRU B2 Belavia
BSX 5B Bassaka Air
BTI BT airBaltic
BTK ID Batik Air
BTN B3 Bhutan Airlines
BUC H6 European Air Charter
BUG RT UVT Aero
BVT J8 Berjaya Air
BWA BW Caribbean Airlines
CAI XC Corendon Airlines
CAL CI China Airlines
CAO CA Air China Cargo
CAV MO Calm Air
CAY KX Cayman Airways
CBJ JD Beijing Capital Airlines
CCA CA Air China
CCD CA Dalian Airlines
CCM XK Air Corsica
CDC GJ Loong Air
CDG SC Shandong Airlines
CEB 5J Cebu Pacific
CES MU China Eastern
CFE BA BA Cityflyer
CFG DE Condor
CFS FX Empire Airlines
CGH GT Air Guilin
CGZ GY Colorful Guizhou Airlines
CHB PN West Air
CHH HU Hainan Airlines
CIB DE Condor Berlin
CIN C7 Cinnamon Air
CJT W8 Cargojet Airways
CJX RY Jiangxi Air
CKK CK China Cargo Airlines
CKS K4 Kalitta Air
CLG CE Chalair
CLH LH Lufthansa CityLine
CLX CV Cargolux
CMP CM Copa Airlines
CND CD Corendon Dutch Airlines
CNF PM Canaryfly
CNO SK SAS Connect
CPA CX Cathay Pacific
CPZ CP Compass Airlines
CQH 9C Spring Airlines
CQN OQ Chongqing Airlines
CRC QC Camair-Co
CRK HX Hong Kong Airlines
CRL SS Corsair
CRQ YN Air Creebec
CSA OK CSA Czech Airlines
CSC 3U Sichuan Airlines
CSH FM Shanghai Airlines
CSN CZ China Southern
CSQ II IBC Airways
CSS O3 SF Airlines
CSZ ZH Shenzhen Airlines
CTJ C6 Centrum Air
CTN OU Croatia Airlines
CTV QG Citilink
CUA KN China United Airlines
CUB CU Cubana
CUH UQ Urumqi Air
CVA 3C Air Chathams
CXA MF Xiamen Airlines
CXI XR Corendon Airlines Europe
CYP CY Cyprus Airways
DAE ES DHL Aero Expreso
DAH AH Air Algerie
DAL DL Delta Air Lines
DAO D3 Daallo Airlines
DAT Y9 Lynx Air
DHK ES DHL Air UK
DHX ES DHL International
DIR 4D FLYYO
DKH HO Juneyao Airlines
DLA EN AirDolomiti
DLH LH Lufthansa
DQA Q2 Maldivian
DRC 4H Air Congo
DRK KB Drukair
DRU 6R ALROSA
DSM LA LATAM Argentina
DTA DT TAAG Angola
DTH SF Tassili Airlines
DTR DX DAT
DWI DM Arajet
EAI EI Aer Lingus Regional
EAL EA Eastern Air Lines
EAQ QF Eastern Australia
EDR 8W Fly All Ways
EDV DL Endeavor Air
EDW WK Edelweiss Air
EFW BA BA Euroflyer
EFY VE Clic Air
EIN EI Aer Lingus
EJU U2 easyJet Europe
ELB EL Ellinair
ELY LY El Al
EMU E3 East Asia Airlines
ENT E4 Enter Air
ENY AA Envoy Air
EOK RF Aero K
EPA DZ Donghai Airlines
EQR EJ ECAir - Equatorial Congo Airlines
ERT B8 Eritrean Airlines
ESR ZE Eastar Jet
ETD EY Etihad Airways
ETH ET Ethiopian Airlines
EUK EI Aer Lingus UK
EVA BR EVA Air
EVE E9 Iberojet
EWG EW Eurowings
EWL E6 Eurowings Europe
EWR ZD EWA Air
EXP I4 Island Air Express
EXS LS Jet2
EXV 8D FitsAir
EZE T3 Eastern Airways
EZS U2 easyJet Switzerland
EZY U2 easyJet
FAB 7F First Air
FAD F3 flyadeal
FBA IF Fly Baghdad
FBU BF French Bee
FBZ FO Flybondi
FDA JH Fuji Dream Airlines
FDB FZ Flydubai
FDX FX FedEx Express
FEA FE FAT Far Eastern Air Transport
FEG FT FlyEgypt
FFM FY Firefly
FFT F9 Frontier Airlines
FHY FH Freebird Airlines
FIA 5F Fly One
FIE 3F FLYONE Armenia
FIN AY Finnair
FJI FJ Fiji Airways
FJL 9P FlyJinnah
FLE F8 Flair Airlines
FLI RC Atlantic Airways
FPO 5O ASL Airlines France
FPY OG PLAY
FWI TX Air Caraibes
FXI NY Air Iceland Connect
FZA FU Fuzhou Airlines
GAP 2P PAL Express
GCR GS Tianjin Airlines
GDC GX GX Airlines
GEC LH Lufthansa Cargo
GER ZQ German Airways
GFA GF Gulf Air
GIA GA Garuda Indonesia
GJS G7 GoJet
GJT GW GetJet Airlines
GLA ZK Great Lakes Airlines
GLG 2K Avianca Ecuador
GLO G3 GOL
GLR 9M Central Mountain Air
GPD TJ Tradewind Aviation
GRL GL Air Greenland
GSW GM Chair Airlines
GTI 5Y Atlas Air
GUN GV Grant Aviation
GWI EW Germanwings
GZP 4G Gazpromavia
HAL HA Hawaiian Airlines
HBH NS Hebei Airlines
HES HN Heston Airlines
HFA E2 AirHaifa
HFM 5K Hi Fly Malta
HFY 5K Hi Fly
HGB HB Greater Bay Airlines
HHN HR Hahn Air
HIM H9 Himalaya Airlines
HKC HX Hong Kong Air Cargo
HKE UO HK Express
HOP A5 HOP!
HVN VN Vietnam Airlines
HXA G5 China Express Airlines
HYM H7 HiSky
HYS H4 HiSky Europe
IAD I5 AIX Connect
IAE IO IrAero
IAW IA Iraqi Airways
IBB NT Binter Canarias
IBE IB Iberia
IBK DY Norwegian Air International
IBS I2 Iberia Express
IBX FW Ibex Airlines
ICE FI Icelandair
ICV CV Cargolux Italia
IGA TE SkyTaxi
IGO 6E IndiGo
IKA GI Itek Air
IOA I7 IndiaOne Air
IRA IR Iran Air
IRB B9 Iran Airtour
IRC EP Iran Aseman Airlines
IRM W5 Mahan Air
ISR 6H Israir Airlines
ISV AV Islena De Inversiones
ITY AZ ITA Airways
IWY JY InterCaribbean Airways
IYE IY Yemenia
JAA JF Jet Asia Airways
JAC JC Japan Air Commuter
JAF TB TUI fly Belgium
JAI 9W Jet Airways
JAL JL Japan Airlines
JAP JA JetSmart Peru
JAT JA JetSmart
JAV R5 Jordan Aviation
JBA JB Helijet
JBU B6 JetBlue
JES WJ JetSmart Argentina
JIA AA PSA Airlines
JJA 7C Jeju Air
JJP GK Jetstar Japan
JLJ JL J-Air
JMA JM Jambojet
JNA LJ Jin Air
JOS ES DHL de Guatemala
JSA 3K Jetstar Asia
JST JQ Jetstar
JSX XE JSX Air
JTA NU Japan Transocean Air
JYH AQ 9 Air
JZA AC Air Canada Jazz
JZR J9 Jazeera Airways
KAC KU Kuwait Airways
KAL KE Korean Air
KAP 9K Cape Air
KCH 3Q KC International Airlines
KEM 5Z CemAir
KEN M5 Kenmore Air
KHV K6 Air Cambodia
KII K4 Kalitta Charters II
KLC KL KLM Cityhopper
KLM KL KLM
KME KR Cambodia Airways
KMF RQ Kam Air
KNA KY Kunming Airlines
KNE XY Flynas
KOR JS Air Koryo
KQA KQ Kenya Airways
KRP V3 Carpatair
KTC KT AirAsia Cambodia
KYE GG Sky Lease Cargo
KZR KC Air Astana
KZU GO ULS Airlines Cargo
LAA LN Libyan Airlines
LAM TM LAM Mozambique
LAN LA LATAM Airlines
LAO QV Lao Airlines
LAP LA LATAM Paraguay
LAV AP AlbaStar
LBT BJ Nouvelair
LCO LA LATAM Cargo Chile
LCT YQ TAR Mexico
LDA FR Lauda Europe
LER QL Laser Airlines
LGL LG Luxair
LHX VL Lufthansa City Airlines
LKE 8L Lucky Air
LLM YC Yamal Airlines
LLR 9I Alliance Air
LMU UJ AlMasria Universal Airlines
LNE LA LATAM Ecuador
LNI JT Lion Air
LNK 4Z Airlink
LOG LM Loganair
LOT LO LOT Polish Airlines
LPE LA LATAM Peru
LRC LR Avianca Costa Rica
LRS RZ SANSA
LVL LL Level
LWA YL Libyan Wings
LWG BN Luxwing
LXP LA LATAM Express
LYC L2 Lynden Air Cargo
LZB FB Bulgaria Air
MAA M7 MasAir
MAC G9 Air Arabia Maroc
MAI L6 Mauritania Airlines
MAS MH Malaysia Airlines
MAU MK Air Mauritius
MAV NR Manta Air
MAY FR Malta Air
MDA AE Mandarin Airlines
MDG MD Air Madagascar
MEA ME Middle East Airlines
MGL OM MIAT Mongolian Airlines
MLA Q5 40-Mile Air
MLD 9U Air Moldova
MMA 8M Myanmar Airways International
MML MR Hunnu Air
MMZ YU EuroAtlantic Airways
MNB MB MNG Airlines
MNE 4O Air Montenegro
MNO JE Mango
MOV NN VIM Airlines
MPE 5T Canadian North
MPH MP Martinair
MSA M4 Mistral Air
MSC SM Air Cairo
MSI M9 Motor Sich Airlines
MSR MS EgyptAir
MTN FX Mountain Air Cargo
MWG MY AirBorneo
MXD OD Batik Air Malaysia
MXY MX Breeze Airways
MYI 7M MAYAir
NAC NC Northern Air Cargo
NAX DY Norwegian
NBT N0 Norse Atlantic Airways
NCA KZ Nippon Cargo Airlines
NCR N8 National Airlines
NCT XW NokScoot
NFA M3 North Flying
NIA NP Nile Air
NIH IN NAM Air
NIN 6N Niger Airlines
NKS NK Spirit Airlines
NLY HG Niki
NMB SW Air Namibia
NOK DD Nok Air
NOS NO Neos
NOV O9 NOVA Airlines
NOZ DY Norwegian
NRL N5 Nolinor Aviation
NSE 9R SATENA
NSZ DY Norwegian Air Sweden
NTH JL Hokkaido Air System
NVD X9 Avion Express Lithuania
NVQ VQ Novoair
NWK QF Network Aviation
NWL HW North-Wright Airways
NWS N4 Nordwind Airlines
NYT YT Yeti Airlines
OAE OY Omni Air International
OAL OA Olympic Air
OAW 2L Helvetic Airways
OCA R7 Aserca Airlines
OCN 4Y Discover Airlines
OEA OX Orient Thai Airlines
OHY 8Q Onur Air
OKA BK Okay Airways
OMA WY Oman Air
OMS OV SalamAir
ONE O6 Avianca Brazil
PAC PO Polar Air Cargo
PAL PR Philippine Airlines
PAS IP Pelita Air
PBD DP Pobeda
PCO 8P Pacific Coastal Airlines
PDT AA Piedmont Airlines
PEL OT Aeropelican Air Services
PEV PE People's
PFZ P0 Proflight Zambia
PGA NI Portugalia Airlines
PGT PC Pegasus Airlines
PIA PK Pakistan International
PIC BL Pacific Airlines
PJS PP Jet Aviation Business
PLR J3 Northwestern Air
POE PD Porter Airlines
PRF PW Precision Air
PSC P6 Pascan Aviation
PTA WE Parata Air
PTB 2Z VOEPASS
PTR P3 Porter Airlines
PUE PU Plus Ultra
PVL PB PAL Airlines
PVV FP Fly Pro
PWD 7N PAWA Dominicana
QDA QW Qingdao Airlines
QFA QF Qantas
QGA 7W Windrose Airlines
QLK QF QantasLink
QQE QR Qatar Executive
QSM QB Qeshm Air
QTR QR Qatar Airways
QXE AS Horizon Air
RAC NU Ryukyu Air Commuter
RAM AT Royal Air Maroc
RAR GZ Air Rarotonga
RBA BI Royal Brunei Airlines
RBG G9 Air Arabia Egypt
REU UU Air Austral
RIV GP APG Airlines
RJA RJ Royal Jordanian
RLH DR Ruili Airlines
RLU 7R RusLine
RLX 6G Go2Sky
RMY TH Raya Airways
RNA RA Nepal Airlines
RON ON Nauru Airlines
ROT RO TAROM
ROU RV Air Canada Rouge
RPA YX Republic Airways
RPB P5 Wingo
RUC 5R Rutaca Airlines
RUK FR Ryanair UK
RUN 9T Air ACT
RWD WB RwandAir
RWZ WZ Red Wings
RXA ZL Rex - Regional Express
RXI RX Riyadh Air
RYA 7S Ryan Air Services
RYL RW Royal Air Philippines
RYR FR Ryanair
RYS FR Buzz
RZO S4 Azores Airlines
SAA SA South African Airways
SAS SK SAS
SAT SP SATA Air Azores
SBI S7 S7 Airlines
SBO 4E Stabo Air
SBS BB Seaborne Airlines
SBU PV St Barth Commuter
SCE YR Grand Canyon Scenic Airlines
SCO TZ Scoot
SCX SY Sun Country Airlines
SDG S5 Star Air
SDM FV Rossiya
SDR SR SundAir
SEH GQ Sky Express
SEJ SG SpiceJet
SEP ER Serene Air
SEY HM Air Seychelles
SFJ 7G StarFlyer
SFR FA FlySafair
SHA SH Sharp Airlines
SHT BA British Airways Shuttle
SHU HZ Aurora
SHY ZY Sky Airlines
SIA SQ Singapore Airlines
SIL 3M Silver Airways
SJB KI SKS Airways
SJO IJ Spring Japan
SJV IU Super Air Jet
SJX JX STARLUX Airlines
SJY SJ Sriwijaya Air
SKK KP ASKY Airlines
SKU H2 Sky Airline
SKW OO SkyWest
SKY BC Skymark Airlines
SLI 5D Aeromexico Connect
SLM PY Surinam Airways
SNC 2Q Air Cargo Carriers
SNG LT LongJiang Airlines
SNJ 6J Solaseed Air
SOL IE Solomon Airlines
SOO 9S Southern Air
SOU 9X Southern Airways Express
SPM PJ Air Saint Pierre
SPQ 9G Sun PhuQuoc Airways
SQC SQ Singapore Airlines Cargo
SQP PQ SkyUp Airlines
SRK SX SkyWork Airlines
SRN P8 SprintAir
SRQ DG Cebgo
SSF D2 Severstal Air Company
SSQ QF Sunstate Airlines
SUD SD Sudan Airways
SUS EZ Sun-Air
SVA SV Saudia
SVR U6 Ural Airlines
SWA WN Southwest Airlines
SWG WG Sunwing
SWR LX Swiss
SWT WT Swiftair
SWU BQ SkyAlps
SXD XG SunExpress Deutschland
SXS XQ SunExpress
SYL R3 Yakutia Airlines
SYR RB Syrian Air
SZB OL Samoa Airways
SZN HC Air Senegal
TAE EQ TAME
TAM LA LATAM Brasil
TAO VW Aeromar
TAP TP TAP Air Portugal
TAR TU Tunisair
TAT TA Avianca El Salvador
TAX XJ Thai AirAsia X
TAY 3V ASL Airlines Belgium
TBA TV Tibet Airlines
TCV VR Cabo Verde Airlines
TCX MT Thomas Cook Airlines
TDM TQ Tandem Aero
TEZ K9 TezJet
TFL OR TUI fly Netherlands
TGW TZ Scoot
TGZ A9 Georgian Airways
THA TG Thai Airways
THT TN Air Tahiti Nui
THY TK Turkish Airlines
TIB AD TRIP Linhas Aéreas
TID 8T Air Tindi
TJT T7 Twin Jet
TKJ VF AJet
TLM SL Thai Lion Air
TNU 8B Transnusa
TOK CG PNG Air
TOM BY TUI Airways
TPA AV Tampa Cargo
TPC TY Air Caledonie
TPU AV Avianca Peru
TQN K3 Taquan Air
TRA HV Transavia
TSC TS Air Transat
TTW IT Tigerair Taiwan
TUA T5 Turkmenistan Airlines
TUI X3 TUI fly
TUX UG Tunisair Express
TVF TO Transavia France
TVJ VZ Thai Vietjet Air
TVS QS Smartwings
TWB TW T'way Air
TWI TI Tailwind Airlines
TYA Y7 NordStar
TZP ZG ZIPAIR
UAE EK Emirates
UAL UA United Airlines
UBA UB Myanmar National Airlines
UBG BS US-Bangla Airlines
UBT Z0 Norse Atlantic UK
UCA UA CommuteAir
UDN Z6 Dniproavia
UEA EU Chengdu Airlines
UGD UR Uganda Airlines
UIA B7 Uni Air
UPS 5X UPS Airlines
URG 3N Airline Urga
USW HJ Humo Air
UTA UT Utair
UTN QU Skyline Express Airline
UTY QQ Alliance Airlines
UZB HY Uzbekistan Airways
VAG VU Vietravel Airlines
VAS VI Atran
VAW F6 Fly2Sky
VBW 2J Air Burkina
VCV V0 Conviasa
VDA VI Volga-Dnepr Airlines
VIR VS Virgin Atlantic
VIV VB Viva Aerobus
VJC VJ Vietjet
VLG VY Vueling
VOE V7 Volotea
VOI Y4 Volaris
VOZ VA Virgin Australia
VQI VP Villa Air
VRE HF Air Cote d'Ivoire
VSV DV SCAT
VTA VT Air Tahiti
VTE LF Contour Airlines
VTI UK Vistara
VVC VH Viva Air Colombia
VXP XP Avelo Airlines
WAZ W6 Wizz Air Abu Dhabi
WEN WS WestJet Encore
WFL 2W World2Fly
WIF WF Widerøe
WIG FX Wiggins Airways
WJA WS WestJet
WMT W6 Wizz Air Malta
WON IW Wings Air
WOW WW WOW Air
WRF 8V Wright Air Service
WUK W6 Wizz Air UK
WZZ W6 Wizz Air
XAR XN XpressAir
XAU A8 AeroLink
XAX D7 AirAsia X
XLK F2 Safarilink Aviation
YZR Y8 Suparna Airlines
"""

AIRLINES = {i: (code, name) for i, code, name in (line.split(" ", 2) for line in _TEXT.strip().splitlines())}
