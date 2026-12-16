/**
 * Complete Official Myanmar Administrative Divisions (15 Regions/States/Union Territory)
 * and ~330 Official Townships with both Burmese (mm) and English (en) names,
 * plus fallback options for Abroad/Other and Manual Township entry.
 */

export interface MyanmarTownship {
  mm: string;
  en: string;
}

export interface MyanmarDivision {
  code: string;
  mm: string;
  en: string;
  townships: MyanmarTownship[];
}

export const ABROAD_OTHER_DIVISION_CODE = 'ABROAD_OTHER';
export const ABROAD_OTHER_DIVISION_MM = 'ပြည်ပ / အခြား';
export const ABROAD_OTHER_DIVISION_EN = 'Abroad / Other';

export const OTHER_TOWNSHIP_MM = 'အခြားမြို့နယ် / မြို့နယ်ခွဲ';
export const OTHER_TOWNSHIP_EN = 'Other - Type Manually';

export const OTHER_TOWNSHIP_OPTION: MyanmarTownship = {
  mm: OTHER_TOWNSHIP_MM,
  en: OTHER_TOWNSHIP_EN,
};

export const MYANMAR_DIVISIONS: MyanmarDivision[] = [
  {
    code: 'YGN',
    mm: 'ရန်ကုန်တိုင်းဒေသကြီး',
    en: 'Yangon Region',
    townships: [
      { mm: 'အလုံမြို့နယ်', en: 'Ahlone' },
      { mm: 'ဗဟန်းမြို့နယ်', en: 'Bahan' },
      { mm: 'ဗိုလ်တထောင်မြို့နယ်', en: 'Botahtaung' },
      { mm: 'ကိုကိုးကျွန်းမြို့နယ်', en: 'Cocokyun' },
      { mm: 'ဒဂုံမြို့နယ်', en: 'Dagon' },
      { mm: 'ဒဂုံမြို့သစ် (အရှေ့ပိုင်း) မြို့နယ်', en: 'Dagon Myothit (East)' },
      { mm: 'ဒဂုံမြို့သစ် (မြောက်ပိုင်း) မြို့နယ်', en: 'Dagon Myothit (North)' },
      { mm: 'ဒဂုံမြို့သစ် (ဆိပ်ကမ်း) မြို့နယ်', en: 'Dagon Myothit (Seikkan)' },
      { mm: 'ဒဂုံမြို့သစ် (တောင်ပိုင်း) မြို့နယ်', en: 'Dagon Myothit (South)' },
      { mm: 'ဒလမြို့နယ်', en: 'Dala' },
      { mm: 'ဒေါပုံမြို့နယ်', en: 'Dawbon' },
      { mm: 'လှိုင်မြို့နယ်', en: 'Hlaing' },
      { mm: 'လှိုင်သာယာ (အရှေ့ပိုင်း) မြို့နယ်', en: 'Hlaingthaya (East)' },
      { mm: 'လှိုင်သာယာ (အနောက်ပိုင်း) မြို့နယ်', en: 'Hlaingthaya (West)' },
      { mm: 'လှည်းကူးမြို့နယ်', en: 'Hlegu' },
      { mm: 'မှော်ဘီမြို့နယ်', en: 'Hmawbi' },
      { mm: 'ထန်းတပင်မြို့နယ်', en: 'Htantabin' },
      { mm: 'အင်းစိန်မြို့နယ်', en: 'Insein' },
      { mm: 'ကမာရွတ်မြို့နယ်', en: 'Kamayut' },
      { mm: 'ကော့မှူးမြို့နယ်', en: 'Kawhmu' },
      { mm: 'ခရမ်းမြို့နယ်', en: 'Kayan' },
      { mm: 'ကွမ်းခြံကုန်းမြို့နယ်', en: 'Kungyangon' },
      { mm: 'ကျောက်တံတားမြို့နယ်', en: 'Kyauktada' },
      { mm: 'ကျောက်တန်းမြို့နယ်', en: 'Kyauktan' },
      { mm: 'ကြည့်မြင်တိုင်မြို့နယ်', en: 'Kyeemyindaing' },
      { mm: 'လမ်းမတော်မြို့နယ်', en: 'Lanmadaw' },
      { mm: 'လသာမြို့နယ်', en: 'Latha' },
      { mm: 'မရမ်းကုန်းမြို့နယ်', en: 'Mayangone' },
      { mm: 'မင်္ဂလာတောင်ညွန့်မြို့နယ်', en: 'Mingalar Taungnyunt' },
      { mm: 'မင်္ဂလာဒုံမြို့နယ်', en: 'Mingaladon' },
      { mm: 'မြောက်ဥက္ကလာပမြို့နယ်', en: 'North Okkalapa' },
      { mm: 'ပန်းဘဲတန်းမြို့နယ်', en: 'Pabedan' },
      { mm: 'ပုဇွန်တောင်မြို့နယ်', en: 'Pazundaung' },
      { mm: 'စမ်းချောင်းမြို့နယ်', en: 'Sanchaung' },
      { mm: 'ဆိပ်ကြီးခနောင်တိုမြို့နယ်', en: 'Seikgyi Kanaungto' },
      { mm: 'ရွှေပြည်သာမြို့နယ်', en: 'Shwepyitha' },
      { mm: 'တောင်ဥက္ကလာပမြို့နယ်', en: 'South Okkalapa' },
      { mm: 'တိုက်ကြီးမြို့နယ်', en: 'Taikkyi' },
      { mm: 'တာမွေမြို့နယ်', en: 'Tamwe' },
      { mm: 'သာကေတမြို့နယ်', en: 'Thaketa' },
      { mm: 'သန်လျင်မြို့နယ်', en: 'Thanlyin' },
      { mm: 'သင်္ဃန်းကျွန်းမြို့နယ်', en: 'Thingangyun' },
      { mm: 'သုံးခွမြို့နယ်', en: 'Thongwa' },
      { mm: 'တွံတေးမြို့နယ်', en: 'Twantay' },
      { mm: 'ရန်ကင်းမြို့နယ်', en: 'Yankin' },
    ],
  },
  {
    code: 'MDY',
    mm: 'မန္တလေးတိုင်းဒေသကြီး',
    en: 'Mandalay Region',
    townships: [
      { mm: 'အမရပူရမြို့နယ်', en: 'Amarapura' },
      { mm: 'အောင်မြေသာစံမြို့နယ်', en: 'Aungmyaythazan' },
      { mm: 'ချမ်းအေးသာစံမြို့နယ်', en: 'Chanayethazan' },
      { mm: 'ချမ်းမြသာစည်မြို့နယ်', en: 'Chanmyathazi' },
      { mm: 'ကျောက်ပန်းတောင်းမြို့နယ်', en: 'Kyaukpadaung' },
      { mm: 'ကျောက်ဆည်မြို့နယ်', en: 'Kyaukse' },
      { mm: 'မတ္တရာမြို့နယ်', en: 'Madaya' },
      { mm: 'မဟာအောင်မြေမြို့နယ်', en: 'Maha Aungmyay' },
      { mm: 'မလှိုင်မြို့နယ်', en: 'Mahlaing' },
      { mm: 'မိတ္ထီလာမြို့နယ်', en: 'Meiktila' },
      { mm: 'မိုးကုတ်မြို့နယ်', en: 'Mogok' },
      { mm: 'မြင်းခြံမြို့နယ်', en: 'Myingyan' },
      { mm: 'မြစ်သားမြို့နယ်', en: 'Myittha' },
      { mm: 'နွားထိုးကြီးမြို့နယ်', en: 'Natogyi' },
      { mm: 'ငါန်းဇွန်မြို့နယ်', en: 'Ngazun' },
      { mm: 'ညောင်ဦးမြို့နယ်', en: 'Nyaung-U' },
      { mm: 'ပုသိမ်ကြီးမြို့နယ်', en: 'Patheingyi' },
      { mm: 'ပျော်ဘွယ်မြို့နယ်', en: 'Pyawbwe' },
      { mm: 'ပြည်ကြီးတံခွန်မြို့နယ်', en: 'Pyigyidagun' },
      { mm: 'ပြင်ဦးလွင်မြို့နယ်', en: 'Pyin Oo Lwin' },
      { mm: 'စဉ့်ကူးမြို့နယ်', en: 'Singu' },
      { mm: 'စဉ့်ကိုင်မြို့နယ်', en: 'Sintgaing' },
      { mm: 'တံတားဦးမြို့နယ်', en: 'Tada-U' },
      { mm: 'တောင်သာမြို့နယ်', en: 'Taungtha' },
      { mm: 'သပိတ်ကျင်းမြို့နယ်', en: 'Thabeikkyin' },
      { mm: 'သာစည်မြို့နယ်', en: 'Thazi' },
      { mm: 'ဝမ်းတွင်းမြို့နယ်', en: 'Wundwin' },
      { mm: 'ရမည်းသင်းမြို့နယ်', en: 'Yamethin' },
    ],
  },
  {
    code: 'NPT',
    mm: 'နေပြည်တော် ပြည်ထောင်စုနယ်မြေ',
    en: 'Naypyidaw Union Territory',
    townships: [
      { mm: 'ဒက္ခိဏသီရိမြို့နယ်', en: 'Dekkhinathiri' },
      { mm: 'လယ်ဝေးမြို့နယ်', en: 'Lewe' },
      { mm: 'ဥတ္တရသီရိမြို့နယ်', en: 'Ottarathiri' },
      { mm: 'ပုဗ္ဗသီရိမြို့နယ်', en: 'Pubbathiri' },
      { mm: 'ပျဉ်းမနားမြို့နယ်', en: 'Pyinmana' },
      { mm: 'တပ်ကုန်းမြို့နယ်', en: 'Tatkon' },
      { mm: 'ဇမ္ဗူသီရိမြို့နယ်', en: 'Zabuthiri' },
      { mm: 'ဇေယျာသီရိမြို့နယ်', en: 'Zeyathiri' },
    ],
  },
  {
    code: 'BGO',
    mm: 'ပဲခူးတိုင်းဒေသကြီး',
    en: 'Bago Region',
    townships: [
      { mm: 'ပဲခူးမြို့နယ်', en: 'Bago' },
      { mm: 'ဒိုက်ဦးမြို့နယ်', en: 'Daik-U' },
      { mm: 'ကြို့ပင်ကောက်မြို့နယ်', en: 'Gyobingauk' },
      { mm: 'ထန်းတပင်မြို့နယ်', en: 'Htantabin' },
      { mm: 'ကဝမြို့နယ်', en: 'Kawa' },
      { mm: 'ကျောက်ကြီးမြို့နယ်', en: 'Kyaukkyi' },
      { mm: 'ကျောက်တံခါးမြို့နယ်', en: 'Kyauktaga' },
      { mm: 'လက်ပံတန်းမြို့နယ်', en: 'Letpadan' },
      { mm: 'မင်းလှမြို့နယ်', en: 'Minhla' },
      { mm: 'မိုးညိုမြို့နယ်', en: 'Monyo' },
      { mm: 'နတ်တလင်းမြို့နယ်', en: 'Nattalin' },
      { mm: 'ညောင်လေးပင်မြို့နယ်', en: 'Nyaunglebin' },
      { mm: 'အုတ်ဖိုမြို့နယ်', en: 'Okpho' },
      { mm: 'အုတ်တွင်းမြို့နယ်', en: 'Oktwin' },
      { mm: 'ပန်းတောင်းမြို့နယ်', en: 'Pandaung' },
      { mm: 'ပေါက်ခေါင်းမြို့နယ်', en: 'Paukkhaung' },
      { mm: 'ပေါင်းတည်မြို့နယ်', en: 'Paungde' },
      { mm: 'ဖြူးမြို့နယ်', en: 'Phyu' },
      { mm: 'ပြည်မြို့နယ်', en: 'Pyay' },
      { mm: 'ရွှေကျင်မြို့နယ်', en: 'Shwegyin' },
      { mm: 'ရွှေတောင်မြို့နယ်', en: 'Shwedaung' },
      { mm: 'တောင်ငူမြို့နယ်', en: 'Taungoo' },
      { mm: 'သနပ်ပင်မြို့နယ်', en: 'Thanatpin' },
      { mm: 'သာယာဝတီမြို့နယ်', en: 'Thayarwady' },
      { mm: 'သဲကုန်းမြို့နယ်', en: 'Thegon' },
      { mm: 'ဝေါမြို့နယ်', en: 'Waw' },
      { mm: 'ရေတာရှည်မြို့နယ်', en: 'Yedashe' },
      { mm: 'ဇီးကုန်းမြို့နယ်', en: 'Zigon' },
    ],
  },
  {
    code: 'AYY',
    mm: 'ဧရာဝတီတိုင်းဒေသကြီး',
    en: 'Ayeyarwady Region',
    townships: [
      { mm: 'ဘိုကလေးမြို့နယ်', en: 'Bogale' },
      { mm: 'ဓနုဖြူမြို့နယ်', en: 'Danubyu' },
      { mm: 'ဒေးဒရဲမြို့နယ်', en: 'Dedaye' },
      { mm: 'အိမ်မဲမြို့နယ်', en: 'Einme' },
      { mm: 'ဟင်္သာတမြို့နယ်', en: 'Hinthada' },
      { mm: 'အင်္ဂပူမြို့နယ်', en: 'Ingapu' },
      { mm: 'ကန်ကြီးထောင့်မြို့နယ်', en: 'Kangyidaunt' },
      { mm: 'ကျိုက်လတ်မြို့နယ်', en: 'Kyaiklat' },
      { mm: 'ကြံခင်းမြို့နယ်', en: 'Kyangin' },
      { mm: 'ကျောင်းကုန်းမြို့နယ်', en: 'Kyaunggon' },
      { mm: 'ကျုံပျော်မြို့နယ်', en: 'Kyonpyaw' },
      { mm: 'လပွတ္တာမြို့နယ်', en: 'Labutta' },
      { mm: 'လေးမျက်နှာမြို့နယ်', en: 'Lemyethna' },
      { mm: 'မအူပင်မြို့နယ်', en: 'Maubin' },
      { mm: 'မော်လမြိုင်ကျွန်းမြို့နယ်', en: 'Mawlamyinegyun' },
      { mm: 'မြန်အောင်မြို့နယ်', en: 'Myanaung' },
      { mm: 'မြောင်းမြမြို့နယ်', en: 'Myaungmya' },
      { mm: 'ငပုတောမြို့နယ်', en: 'Ngapudaw' },
      { mm: 'ညောင်တုန်းမြို့နယ်', en: 'Nyaungdon' },
      { mm: 'ပန်းတနော်မြို့နယ်', en: 'Pantanaw' },
      { mm: 'ပုသိမ်မြို့နယ်', en: 'Pathein' },
      { mm: 'ဖျာပုံမြို့နယ်', en: 'Pyapon' },
      { mm: 'သာပေါင်းမြို့နယ်', en: 'Thabaung' },
      { mm: 'ဝါးခယ်မမြို့နယ်', en: 'Wakema' },
      { mm: 'ရေကြည်မြို့နယ်', en: 'Yegyi' },
      { mm: 'ဇလွန်မြို့နယ်', en: 'Zalun' },
    ],
  },
  {
    code: 'SGG',
    mm: 'စစ်ကိုင်းတိုင်းဒေသကြီး',
    en: 'Sagaing Region',
    townships: [
      { mm: 'အရာတော်မြို့နယ်', en: 'Ayadaw' },
      { mm: 'ဗန်းမောက်မြို့နယ်', en: 'Banmauk' },
      { mm: 'ဘုတလင်မြို့နယ်', en: 'Budalin' },
      { mm: 'ချောင်းဦးမြို့နယ်', en: 'Chaung-U' },
      { mm: 'ဟုမ္မလင်းမြို့နယ်', en: 'Homalin' },
      { mm: 'အင်းတော်မြို့နယ်', en: 'Indaw' },
      { mm: 'ကလေးမြို့နယ်', en: 'Kale' },
      { mm: 'ကလေးဝမြို့နယ်', en: 'Kalewa' },
      { mm: 'ကန့်ဘလူမြို့နယ်', en: 'Kanbalu' },
      { mm: 'ကနီမြို့နယ်', en: 'Kani' },
      { mm: 'ကသာမြို့နယ်', en: 'Katha' },
      { mm: 'ကောလင်းမြို့နယ်', en: 'Kawlin' },
      { mm: 'ခန္တီးမြို့နယ်', en: 'Khamti' },
      { mm: 'ခင်ဦးမြို့နယ်', en: 'Khin-U' },
      { mm: 'ကျွန်းလှမြို့နယ်', en: 'Kyunhla' },
      { mm: 'လဟယ်မြို့နယ်', en: 'Lahe' },
      { mm: 'လေရှီးမြို့နယ်', en: 'Lay Shi' },
      { mm: 'မော်လိုက်မြို့နယ်', en: 'Mawlaik' },
      { mm: 'မင်းကင်းမြို့နယ်', en: 'Mingin' },
      { mm: 'မုံရွာမြို့နယ်', en: 'Monywa' },
      { mm: 'မြောင်မြို့နယ်', en: 'Myaung' },
      { mm: 'မြင်းမူမြို့နယ်', en: 'Myinmu' },
      { mm: 'နန်းယွန်းမြို့နယ်', en: 'Nanyun' },
      { mm: 'ပုလဲမြို့နယ်', en: 'Pale' },
      { mm: 'ဖောင်းပြင်မြို့နယ်', en: 'Paungbyin' },
      { mm: 'ပင်လည်ဘူးမြို့နယ်', en: 'Pinlebu' },
      { mm: 'စစ်ကိုင်းမြို့နယ်', en: 'Sagaing' },
      { mm: 'ဆားလင်းကြီးမြို့နယ်', en: 'Salingyi' },
      { mm: 'ရွှေဘိုမြို့နယ်', en: 'Shwebo' },
      { mm: 'ဒီပဲယင်းမြို့နယ်', en: 'Tabayin' },
      { mm: 'တမူးမြို့နယ်', en: 'Tamu' },
      { mm: 'တန့်ဆည်မြို့နယ်', en: 'Taze' },
      { mm: 'ထီးချိုင့်မြို့နယ်', en: 'Tigyaing' },
      { mm: 'ဝက်လက်မြို့နယ်', en: 'Wetlet' },
      { mm: 'ဝန်းသိုမြို့နယ်', en: 'Wuntho' },
      { mm: 'ရေဦးမြို့နယ်', en: 'Ye-U' },
      { mm: 'ယင်းမာပင်မြို့နယ်', en: 'Yinmarbin' },
    ],
  },
  {
    code: 'MGW',
    mm: 'မကွေးတိုင်းဒေသကြီး',
    en: 'Magway Region',
    townships: [
      { mm: 'အောင်လံမြို့နယ်', en: 'Aunglan' },
      { mm: 'ချောက်မြို့နယ်', en: 'Chauk' },
      { mm: 'ဂန့်ဂေါမြို့နယ်', en: 'Gangaw' },
      { mm: 'ကံမမြို့နယ်', en: 'Kamma' },
      { mm: 'မကွေးမြို့နယ်', en: 'Magway' },
      { mm: 'မင်းဘူးမြို့နယ်', en: 'Minbu' },
      { mm: 'မင်းတုန်းမြို့နယ်', en: 'Mindon' },
      { mm: 'မင်းလှမြို့နယ်', en: 'Minhla' },
      { mm: 'မြိုင်မြို့နယ်', en: 'Myaing' },
      { mm: 'မြို့သစ်မြို့နယ်', en: 'Myothit' },
      { mm: 'နတ်မောက်မြို့နယ်', en: 'Natmauk' },
      { mm: 'ငဖဲမြို့နယ်', en: 'Ngape' },
      { mm: 'ပခုက္ကူမြို့နယ်', en: 'Pakokku' },
      { mm: 'ပေါက်မြို့နယ်', en: 'Pauk' },
      { mm: 'ပွင့်ဖြူမြို့နယ်', en: 'Pwintbyu' },
      { mm: 'စလင်းမြို့နယ်', en: 'Salin' },
      { mm: 'ဆောမြို့နယ်', en: 'Saw' },
      { mm: 'ဆိပ်ဖြူမြို့နယ်', en: 'Seikphyu' },
      { mm: 'စေတုတ္တရာမြို့နယ်', en: 'Sidoktaya' },
      { mm: 'ဆင်ပေါင်ဝဲမြို့နယ်', en: 'Sinbaungwe' },
      { mm: 'တောင်တွင်းကြီးမြို့နယ်', en: 'Taungdwingyi' },
      { mm: 'သရက်မြို့နယ်', en: 'Thayet' },
      { mm: 'ထီးလင်းမြို့နယ်', en: 'Tilin' },
      { mm: 'ရေနံချောင်းမြို့နယ်', en: 'Yenangyaung' },
      { mm: 'ရေစကြိုမြို့နယ်', en: 'Yesagyo' },
    ],
  },
  {
    code: 'TNY',
    mm: 'တနင်္သာရီတိုင်းဒေသကြီး',
    en: 'Tanintharyi Region',
    townships: [
      { mm: 'ဘုတ်ပြင်းမြို့နယ်', en: 'Bokpyin' },
      { mm: 'ထားဝယ်မြို့နယ်', en: 'Dawei' },
      { mm: 'ကော့သောင်းမြို့နယ်', en: 'Kawthoung' },
      { mm: 'ကျွန်းစုမြို့နယ်', en: 'Kyunsu' },
      { mm: 'လောင်းလုံးမြို့နယ်', en: 'Launglon' },
      { mm: 'မြိတ်မြို့နယ်', en: 'Myeik' },
      { mm: 'ပုလောမြို့နယ်', en: 'Palaw' },
      { mm: 'တနင်္သာရီမြို့နယ်', en: 'Tanintharyi' },
      { mm: 'သရက်ချောင်းမြို့နယ်', en: 'Thayetchaung' },
      { mm: 'ရေဖြူမြို့နယ်', en: 'Yebyu' },
    ],
  },
  {
    code: 'SHN',
    mm: 'ရှမ်းပြည်နယ်',
    en: 'Shan State',
    townships: [
      { mm: 'ဟိုပန်မြို့နယ်', en: 'Hopang' },
      { mm: 'ဟိုပုံးမြို့နယ်', en: 'Hopong' },
      { mm: 'ဆီဆိုင်မြို့နယ်', en: 'Hsihseng' },
      { mm: 'သီပေါမြို့နယ်', en: 'Hsipaw' },
      { mm: 'ကလောမြို့နယ်', en: 'Kalaw' },
      { mm: 'ကျိုင်းတုံမြို့နယ်', en: 'Kengtung' },
      { mm: 'ကွမ်းလုံမြို့နယ်', en: 'Kunlong' },
      { mm: 'ကွမ်ဟိန်းမြို့နယ်', en: 'Kunhing' },
      { mm: 'ကွတ်ခိုင်မြို့နယ်', en: 'Kutkai' },
      { mm: 'ကျောက်မဲမြို့နယ်', en: 'Kyaukme' },
      { mm: 'ကျေးသီးမြို့နယ်', en: 'Kyethi' },
      { mm: 'လဲချားမြို့နယ်', en: 'Laihka' },
      { mm: 'လင်းခေးမြို့နယ်', en: 'Langkho' },
      { mm: 'လားရှိုးမြို့နယ်', en: 'Lashio' },
      { mm: 'လောက်ကိုင်မြို့နယ်', en: 'Laukkaing' },
      { mm: 'ရပ်စောက်မြို့နယ်', en: 'Lawksawk' },
      { mm: 'လွိုင်လင်မြို့နယ်', en: 'Loilen' },
      { mm: 'မဘိမ်းမြို့နယ်', en: 'Mabein' },
      { mm: 'မန်တုံမြို့နယ်', en: 'Manton' },
      { mm: 'မက်မန်းမြို့နယ်', en: 'Matman' },
      { mm: 'မောက်မယ်မြို့နယ်', en: 'Mawkmai' },
      { mm: 'မိုင်းဖြတ်မြို့နယ်', en: 'Monghpyak' },
      { mm: 'မိုင်းဆတ်မြို့နယ်', en: 'Monghsat' },
      { mm: 'မိုင်းကိုင်မြို့နယ်', en: 'Mongkaing' },
      { mm: 'မိုင်းခတ်မြို့နယ်', en: 'Mongkhet' },
      { mm: 'မိုင်းလားမြို့နယ်', en: 'Mongla' },
      { mm: 'မိုင်းမောမြို့နယ်', en: 'Mongmao' },
      { mm: 'မိုင်းမိတ်မြို့နယ်', en: 'Mongmit' },
      { mm: 'မိုင်းနောင်မြို့နယ်', en: 'Mongnai' },
      { mm: 'မိုင်းပန်မြို့နယ်', en: 'Mongpan' },
      { mm: 'မိုင်းပျဉ်းမြို့နယ်', en: 'Mongping' },
      { mm: 'မိုင်းရှူးမြို့နယ်', en: 'Monghsu' },
      { mm: 'မိုင်းတုံမြို့နယ်', en: 'Mongton' },
      { mm: 'မိုင်းရယ်မြို့နယ်', en: 'Mongyai' },
      { mm: 'မိုင်းယန်းမြို့နယ်', en: 'Mongyang' },
      { mm: 'မိုင်းယောင်းမြို့နယ်', en: 'Mongyawng' },
      { mm: 'မူဆယ်မြို့နယ်', en: 'Muse' },
      { mm: 'နမ့်ခမ်းမြို့နယ်', en: 'Namhkan' },
      { mm: 'နမ့်ဆန်မြို့နယ် (မြောက်)', en: 'Namhsan (North)' },
      { mm: 'နမ့်စန်မြို့နယ် (တောင်)', en: 'Nansang (South)' },
      { mm: 'နမ္မတူမြို့နယ်', en: 'Namtu' },
      { mm: 'နားဖန်းမြို့နယ်', en: 'Narphan' },
      { mm: 'နောင်ချိုမြို့နယ်', en: 'Nawnghkio' },
      { mm: 'ညောင်ရွှေမြို့နယ်', en: 'Nyaungshwe' },
      { mm: 'ပန်ဆန်းမြို့နယ်', en: 'Pangsang' },
      { mm: 'ပန်ဝိုင်မြို့နယ်', en: 'Pangwaun' },
      { mm: 'ဖယ်ခုံမြို့နယ်', en: 'Pekon' },
      { mm: 'ပင်းတယမြို့နယ်', en: 'Pindaya' },
      { mm: 'ပင်လောင်းမြို့နယ်', en: 'Pinlaung' },
      { mm: 'တာချီလိတ်မြို့နယ်', en: 'Tachileik' },
      { mm: 'တန့်ယန်းမြို့နယ်', en: 'Tangyan' },
      { mm: 'တောင်ကြီးမြို့နယ်', en: 'Taunggyi' },
      { mm: 'ကုန်းကြမ်းမြို့နယ်', en: 'Konkyan' },
      { mm: 'ရွာငံမြို့နယ်', en: 'Ywangan' },
      { mm: 'သိန္နီမြို့နယ်', en: 'Hseni' },
    ],
  },
  {
    code: 'KCH',
    mm: 'ကချင်ပြည်နယ်',
    en: 'Kachin State',
    townships: [
      { mm: 'ဗန်းမော်မြို့နယ်', en: 'Bhamo' },
      { mm: 'ချီဖွေမြို့နယ်', en: 'Chipwi' },
      { mm: 'ဖားကန့်မြို့နယ်', en: 'Hpakan' },
      { mm: 'အင်ဂျန်းယန်မြို့နယ်', en: 'Injangyang' },
      { mm: 'ခေါင်လန်ဖူးမြို့နယ်', en: 'Kawnglanghpu' },
      { mm: 'မချမ်းဘောမြို့နယ်', en: 'Machanbaw' },
      { mm: 'မံစီမြို့နယ်', en: 'Mansi' },
      { mm: 'မိုးကောင်းမြို့နယ်', en: 'Mogaung' },
      { mm: 'မိုးညှင်းမြို့နယ်', en: 'Mohnyin' },
      { mm: 'မိုးမောက်မြို့နယ်', en: 'Momauk' },
      { mm: 'မြစ်ကြီးနားမြို့နယ်', en: 'Myitkyina' },
      { mm: 'နောင်မွန်းမြို့နယ်', en: 'Nawngmun' },
      { mm: 'ပူတာအိုမြို့နယ်', en: 'Puta-O' },
      { mm: 'ရွှေကူမြို့နယ်', en: 'Shwegu' },
      { mm: 'ဆွမ်ပရာဘွမ်မြို့နယ်', en: 'Sumprabum' },
      { mm: 'တနိုင်းမြို့နယ်', en: 'Tanai' },
      { mm: 'ဆော့လော်မြို့နယ်', en: 'Tsawlaw' },
      { mm: 'ဝိုင်းမော်မြို့နယ်', en: 'Waingmaw' },
    ],
  },
  {
    code: 'KYH',
    mm: 'ကယားပြည်နယ်',
    en: 'Kayah State',
    townships: [
      { mm: 'ဘောလခဲမြို့နယ်', en: 'Bawlakhe' },
      { mm: 'ဒီးမော့ဆိုမြို့နယ်', en: 'Demoso' },
      { mm: 'ဖားဆောင်းမြို့နယ်', en: 'Hpasawng' },
      { mm: 'ဖရူဆိုမြို့နယ်', en: 'Hpruso' },
      { mm: 'လွိုင်ကော်မြို့နယ်', en: 'Loikaw' },
      { mm: 'မယ်စဲ့မြို့နယ်', en: 'Mese' },
      { mm: 'ရှားတောမြို့နယ်', en: 'Shadaw' },
    ],
  },
  {
    code: 'KYN',
    mm: 'ကရင်ပြည်နယ်',
    en: 'Kayin State',
    townships: [
      { mm: 'လှိုင်းဘွဲမြို့နယ်', en: 'Hlaingbwe' },
      { mm: 'ဘားအံမြို့နယ်', en: 'Hpa-An' },
      { mm: 'ဖာပွန်မြို့နယ်', en: 'Hpapun' },
      { mm: 'ကော့ကရိတ်မြို့နယ်', en: 'Kawkareik' },
      { mm: 'ကြာအင်းဆိပ်ကြီးမြို့နယ်', en: 'Kyainseikgyi' },
      { mm: 'မြဝတီမြို့နယ်', en: 'Myawaddy' },
      { mm: 'သံတောင်ကြီးမြို့နယ်', en: 'Thandaunggyi' },
    ],
  },
  {
    code: 'CHN',
    mm: 'ချင်းပြည်နယ်',
    en: 'Chin State',
    townships: [
      { mm: 'ဖလမ်းမြို့နယ်', en: 'Falam' },
      { mm: 'ဟားခါးမြို့နယ်', en: 'Hakha' },
      { mm: 'ထန်တလန်မြို့နယ်', en: 'Thantlang' },
      { mm: 'ကန်ပက်လက်မြို့နယ်', en: 'Kanpetlet' },
      { mm: 'မတူပီမြို့နယ်', en: 'Matupi' },
      { mm: 'မင်းတပ်မြို့နယ်', en: 'Mindat' },
      { mm: 'ပလက်ဝမြို့နယ်', en: 'Paletwa' },
      { mm: 'တီးတိန်မြို့နယ်', en: 'Tedim' },
      { mm: 'တွန်းဇံမြို့နယ်', en: 'Tonzang' },
    ],
  },
  {
    code: 'MON',
    mm: 'မွန်ပြည်နယ်',
    en: 'Mon State',
    townships: [
      { mm: 'ဘီးလင်းမြို့နယ်', en: 'Bilin' },
      { mm: 'ချောင်းဆုံမြို့နယ်', en: 'Chaungzon' },
      { mm: 'ကျိုက်မရောမြို့နယ်', en: 'Kyaikmaraw' },
      { mm: 'ကျိုက်ထိုမြို့နယ်', en: 'Kyaikto' },
      { mm: 'မော်လမြိုင်မြို့နယ်', en: 'Mawlamyine' },
      { mm: 'မုဒုံမြို့နယ်', en: 'Mudon' },
      { mm: 'ပေါင်မြို့နယ်', en: 'Paung' },
      { mm: 'သံဖြူဇရပ်မြို့နယ်', en: 'Thanbyuzayat' },
      { mm: 'သထုံမြို့နယ်', en: 'Thaton' },
      { mm: 'ရေးမြို့နယ်', en: 'Ye' },
    ],
  },
  {
    code: 'RKH',
    mm: 'ရခိုင်ပြည်နယ်',
    en: 'Rakhine State',
    townships: [
      { mm: 'အမ်းမြို့နယ်', en: 'Ann' },
      { mm: 'ဘူးသီးတောင်မြို့နယ်', en: 'Buthidaung' },
      { mm: 'ဂွမြို့နယ်', en: 'Gwa' },
      { mm: 'ကျောက်ဖြူမြို့နယ်', en: 'Kyaukpyu' },
      { mm: 'ကျောက်တော်မြို့နယ်', en: 'Kyauktaw' },
      { mm: 'မာန်အောင်မြို့နယ်', en: 'Munaung' },
      { mm: 'မောင်တောမြို့နယ်', en: 'Maungdaw' },
      { mm: 'မင်းပြားမြို့နယ်', en: 'Minbya' },
      { mm: 'မြောက်ဦးမြို့နယ်', en: 'Mrauk-U' },
      { mm: 'မြေပုံမြို့နယ်', en: 'Myebon' },
      { mm: 'ပေါက်တောမြို့နယ်', en: 'Pauktaw' },
      { mm: 'ပုဏ္ဏားကျွန်းမြို့နယ်', en: 'Ponnagyun' },
      { mm: 'ရမ်းဗြဲမြို့နယ်', en: 'Ramree' },
      { mm: 'ရသေ့တောင်မြို့နယ်', en: 'Rathedaung' },
      { mm: 'စစ်တွေမြို့နယ်', en: 'Sittwe' },
      { mm: 'သံတွဲမြို့နယ်', en: 'Thandwe' },
      { mm: 'တောင်ကုတ်မြို့နယ်', en: 'Toungup' },
    ],
  },
];

export const ALL_DIVISION_OPTIONS: Array<{ code: string; mm: string; en: string }> = [
  ...MYANMAR_DIVISIONS.map((d) => ({ code: d.code, mm: d.mm, en: d.en })),
  {
    code: ABROAD_OTHER_DIVISION_CODE,
    mm: ABROAD_OTHER_DIVISION_MM,
    en: ABROAD_OTHER_DIVISION_EN,
  },
];

const MYANMAR_DIGIT_MAP: Record<string, string> = {
  '၀': '0',
  '၁': '1',
  '၂': '2',
  '၃': '3',
  '၄': '4',
  '၅': '5',
  '၆': '6',
  '၇': '7',
  '၈': '8',
  '၉': '9',
};

/**
 * Converts Myanmar numerals (၀-၉) to ASCII English digits (0-9).
 */
export function normalizeMyanmarDigits(input: string): string {
  return (input || '').replace(/[၀-၉]/g, (ch) => MYANMAR_DIGIT_MAP[ch] ?? ch);
}

/**
 * Normalizes a phone string by converting Myanmar digits to English and stripping spaces/hyphens/parentheses.
 */
export function normalizePhoneInput(raw: string): string {
  const ascii = normalizeMyanmarDigits(raw);
  return ascii.replace(/[\s\-().,]/g, '');
}

/**
 * Validates phone number:
 * - For Myanmar regions: requires `09...` and 9 to 11 digits (accepting optional `+959...` -> normalized to `09...`).
 * - For Abroad/Other: requires at least 7 digits (supports `+` prefix).
 */
export function validateMyanmarPhone(
  raw: string,
  isAbroad: boolean
): { valid: boolean; normalized: string; error?: string } {
  const cleaned = normalizePhoneInput(raw);
  if (!cleaned) {
    return { valid: false, normalized: '', error: 'ဖုန်းနံပါတ် ထည့်သွင်းပေးပါ' };
  }

  if (isAbroad) {
    const digitsOnly = cleaned.replace(/[^0-9]/g, '');
    if (digitsOnly.length < 7 || digitsOnly.length > 15) {
      return {
        valid: false,
        normalized: cleaned,
        error: 'ပြည်ပဖုန်းနံပါတ် မှန်ကန်စွာ ထည့်သွင်းပေးပါ (အနည်းဆုံး ၇ လုံး)',
      };
    }
    return { valid: true, normalized: cleaned };
  }

  let normalized = cleaned;
  if (normalized.startsWith('+959')) {
    normalized = '09' + normalized.slice(4);
  } else if (normalized.startsWith('959') && normalized.length >= 11) {
    normalized = '09' + normalized.slice(3);
  }

  if (!/^09\d{7,9}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'မြန်မာဖုန်းနံပါတ် မှန်ကန်စွာ ထည့်သွင်းပေးပါ (ဥပမာ - 09xxxxxxxxx · ၉ မှ ၁၁ လုံး)',
    };
  }

  return { valid: true, normalized };
}

/**
 * Finds a division by its Burmese name, English name, or code.
 */
export function findDivisionByNameOrCode(val?: string): MyanmarDivision | undefined {
  if (!val) return undefined;
  const q = val.trim().toLowerCase();
  return MYANMAR_DIVISIONS.find(
    (d) => d.mm === val.trim() || d.code.toLowerCase() === q || d.en.toLowerCase() === q
  );
}

/**
 * Returns full display address combining street address, township, and region cleanly without duplicating parts.
 */
export function formatStructuredAddress(parts: {
  streetAddress?: string;
  township?: string;
  region?: string;
  fallbackAddress?: string;
}): string {
  const street = (parts.streetAddress || '').trim();
  const township = (parts.township || '').trim();
  const region = (parts.region || '').trim();

  if (!street && !township && !region) {
    return (parts.fallbackAddress || '').trim();
  }

  const segments: string[] = [];
  if (street) segments.push(street);
  if (township && !street.includes(township)) segments.push(township);
  if (region && !street.includes(region) && !township.includes(region)) {
    segments.push(region);
  }
  return segments.join('၊ ');
}

/**
 * Resolves a record's standardized Region/State name for Admin Region filtering,
 * gracefully supporting legacy free-text records that predate structured fields.
 */
export function inferRegionFromRecord(record: {
  region?: string;
  address?: string;
}): string {
  if (record.region && record.region.trim()) {
    const matched = findDivisionByNameOrCode(record.region);
    if (matched) return matched.mm;
    return record.region.trim();
  }

  const raw = (record.address || '').toLowerCase();
  if (!raw) return '';

  // Keyword heuristics for legacy free-text addresses
  const quickMatchers: Array<{ mm: string; keywords: string[] }> = [
    { mm: 'ရန်ကုန်တိုင်းဒေသကြီး', keywords: ['ရန်ကုန်', 'yangon', 'ygn'] },
    { mm: 'မန္တလေးတိုင်းဒေသကြီး', keywords: ['မန္တလေး', 'mandalay', 'mdy'] },
    { mm: 'နေပြည်တော် ပြည်ထောင်စုနယ်မြေ', keywords: ['နေပြည်တော်', 'ပျဉ်းမနား', 'naypyidaw', 'pyinmana', 'npt'] },
    { mm: 'ပဲခူးတိုင်းဒေသကြီး', keywords: ['ပဲခူး', 'ပြည်မြို့', 'တောင်ငူ', 'bago', 'pyay', 'taungoo'] },
    { mm: 'ဧရာဝတီတိုင်းဒေသကြီး', keywords: ['ဧရာဝတီ', 'ပုသိမ်', 'ဟင်္သာတ', 'ayeyarwady', 'pathein'] },
    { mm: 'စစ်ကိုင်းတိုင်းဒေသကြီး', keywords: ['စစ်ကိုင်း', 'မုံရွာ', 'ရွှေဘို', 'sagaing', 'monywa'] },
    { mm: 'မကွေးတိုင်းဒေသကြီး', keywords: ['မကွေး', 'ပခုက္ကူ', 'magway', 'pakokku'] },
    { mm: 'တနင်္သာရီတိုင်းဒေသကြီး', keywords: ['တနင်္သာရီ', 'ထားဝယ်', 'မြိတ်', 'tanintharyi', 'dawei', 'myeik'] },
    { mm: 'ရှမ်းပြည်နယ်', keywords: ['ရှမ်း', 'တောင်ကြီး', 'လားရှိုး', 'ကလော', 'မူဆယ်', 'shan', 'taunggyi', 'lashio'] },
    { mm: 'ကချင်ပြည်နယ်', keywords: ['ကချင်', 'မြစ်ကြီးနား', 'ဗန်းမော်', 'kachin', 'myitkyina'] },
    { mm: 'ကယားပြည်နယ်', keywords: ['ကယား', 'လွိုင်ကော်', 'kayah', 'loikaw'] },
    { mm: 'ကရင်ပြည်နယ်', keywords: ['ကရင်', 'ဘားအံ', 'မြဝတီ', 'kayin', 'hpa-an', 'myawaddy'] },
    { mm: 'ချင်းပြည်နယ်', keywords: ['ချင်း', 'ဟားခါး', 'chin', 'hakha'] },
    { mm: 'မွန်ပြည်နယ်', keywords: ['မွန်', 'မော်လမြိုင်', 'သထုံ', 'mon', 'mawlamyine'] },
    { mm: 'ရခိုင်ပြည်နယ်', keywords: ['ရခိုင်', 'စစ်တွေ', 'rakhine', 'sittwe'] },
  ];

  for (const item of quickMatchers) {
    if (item.keywords.some((kw) => raw.includes(kw))) {
      return item.mm;
    }
  }

  return '';
}
