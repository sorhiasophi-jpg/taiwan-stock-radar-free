// TWSE/TPEx industry classifications. Keep codes out of the product interface.
// References: TWSE market-data manual and TPEx 1120500265 industry table.
export const INDUSTRY_NAMES={
 '01':'水泥工業','02':'食品工業','03':'塑膠工業','04':'紡織纖維','05':'電機機械',
 '06':'電器電纜','07':'化學生技醫療','08':'玻璃陶瓷','09':'造紙工業','10':'鋼鐵工業',
 '11':'橡膠工業','12':'汽車工業','13':'電子工業','14':'建材營造','15':'航運業',
 '16':'觀光餐旅','17':'金融保險業','18':'貿易百貨','19':'綜合','20':'其他業',
 '21':'化學工業','22':'生技醫療業','23':'油電燃氣業','24':'半導體業','25':'電腦及週邊設備業',
 '26':'光電業','27':'通信網路業','28':'電子零組件業','29':'電子通路業','30':'資訊服務業',
 '31':'其他電子業','32':'文化創意業','33':'農業科技業','34':'電子商務','35':'綠能環保',
 '36':'數位雲端','37':'運動休閒','38':'居家生活'
};
export function industryName(value){
 const text=String(value??'').trim(),code=text.replace(/^產業代碼\s*/, '');
 if(/^\d+$/.test(code))return INDUSTRY_NAMES[code.padStart(2,'0')]||'產業待確認';
 if(!text||/^產業代碼/.test(text))return '產業待確認';
 return text;
}
