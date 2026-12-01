// 一日游路线：steps 中的 id 对应 pois.json；note 为该站的游玩提示（不含价格与时间）
export const ROUTES = [
  {
    id: 'bund-classic',
    name: '外滩-南京路经典线',
    emoji: '🌉',
    color: '#e8553d',
    tagline: '从人民广场一路逛到浦东，白天看老上海，傍晚看新天际线',
    steps: [
      { id: 'peoples-square', note: '从人民广场出发，这里是地铁换乘枢纽，也是整条路线的起点。' },
      { id: 'nanjing-rd', note: '沿南京路步行街一路向东，老字号与新店铺交替出现。' },
      { id: 'bund', note: '走到尽头就是外滩，沿江看万国建筑群，隔江望向陆家嘴。' },
      { id: 'lujiazui-riverside', note: '可乘地铁或轮渡到浦东，在滨江大道回望外滩，傍晚前后尤其适合。' },
      { id: 'pearl', note: '近距离看东方明珠，拍摄浦东天际线的经典位置之一。' },
      { id: 'sh-tower', note: '最后抬头看看上海中心大厦，为这一天收尾。' },
    ],
  },
  {
    id: 'old-city',
    name: '老城厢线',
    emoji: '🏮',
    color: '#c98a2b',
    tagline: '穿过老城厢的街巷，吃小吃、逛园林，最后在江边收尾',
    steps: [
      { id: 'yunnan-rd', note: '从云南南路开始，先来一轮本帮小吃热身。' },
      { id: 'wenmiao', note: '向南走到上海文庙，感受老城厢里安静的一角。' },
      { id: 'yuyuan', note: '再走到豫园，逛逛明代园林里的亭台假山。' },
      { id: 'chenghuangmiao', note: '出园就是城隍庙小吃街，小笼包、点心任选。' },
      { id: 'shiliupu', note: '最后走到十六铺滨江，看黄浦江的船来船往。' },
    ],
  },
  {
    id: 'wukang-walk',
    name: '武康路/梧桐区散步线',
    emoji: '🍂',
    color: '#2fa06a',
    tagline: '穿行在法国梧桐与老洋房之间，适合慢慢走、随手拍',
    steps: [
      { id: 'wukang', note: '从武康大楼出发，这座熨斗形老公寓是梧桐区的招牌。' },
      { id: 'anfu', note: '往北转入安福路，咖啡馆和小店沿街排开。' },
      { id: 'fuxing-park', note: '向东一路走到复兴公园，在梧桐与玫瑰园间歇歇脚。' },
      { id: 'sinan', note: '继续前往思南公馆，成片的花园洋房值得慢慢逛。' },
      { id: 'xintiandi', note: '穿过街区来到新天地，石库门里弄焕新后的样子。' },
      { id: 'tianzifang', note: '最后一站田子坊，在弄堂小店里结束散步。' },
    ],
  },
];

export const CATEGORIES = [
  { id: 'landmark', name: '经典地标', emoji: '🏙️', color: '#e8553d' },
  { id: 'oldstreet', name: '老街与建筑', emoji: '🏮', color: '#c98a2b' },
  { id: 'museum', name: '博物馆与展览', emoji: '🏛️', color: '#6b5bd6' },
  { id: 'park', name: '公园与自然', emoji: '🌳', color: '#2fa06a' },
  { id: 'food', name: '美食街区', emoji: '🍜', color: '#e8892a' },
  { id: 'night', name: '夜景', emoji: '🌃', color: '#2d4bc2' },
];
