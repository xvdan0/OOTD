/* =============================================================
 * OOTD STUDIO — 数据层
 * 集中管理模拟数据 + localStorage 持久化
 * 后续接入后端时，只需替换本文件的读写方法即可
 * ============================================================= */
(function (global) {
  'use strict';

  /* ---------- 图片与头像（全部本地化，无外网依赖） ---------- */
  // 图片已预下载到 images/unsplash/，w 参数保留兼容旧调用但不再影响路径
  const A = global.OOTDAssets;
  const img = (id, w) => A ? A.localImage(id) : `images/unsplash/${id}.jpg`;
  const avatar = (n) => A ? A.avatarFor('user-' + n) : '';

  /* ---------- 筛选维度 ---------- */
  // 网站现有的全部风格；每一种风格对应一个基础社区 tag
  const STYLES = [
    '全部', '极简', '街头', '复古', '通勤', '运动', '日系',
    'Y2K', '机能风', '暗黑系', '山系', '芭蕾风', '老钱风',
    '汉服', '洛丽塔', '新中式', 'JK制服'
  ];
  const OCCASIONS = ['全部', '日常', '通勤', '约会', '旅行', '派对'];
  const SEASONS = ['全部', '春', '夏', '秋', '冬'];

  /* ---------- 社区标签（Tag） ----------
   * 基础 tag 与现有风格一一对应，用户还可以自建 tag。
   * 一篇帖子 / 一套穿搭可以打多个 tag，因此会同时出现在多个社区。
   */
  const TAG_DESC = {
    '极简': '少即是多，黑白灰的克制美学。',
    '街头': '不循规蹈矩，用廓形和态度表达自我。',
    '复古': '旧时光的质感，暖调与怀旧的浪漫。',
    '通勤': '利落干练，都市职场的从容有度。',
    '运动': '动感与机能，把活力穿在身上。',
    '日系': '温柔松弛，自然系的不费力美学。',
    'Y2K': '千禧年的叛逆与闪烁，复古未来主义。',
    '机能风': '功能至上，冷硬线条里的赛博想象。',
    '暗黑系': '暗夜里的浪漫，用黑色书写态度。',
    '山系': '把山野穿进城市，大地色的自由呼吸。',
    '芭蕾风': '轻盈柔软，像云朵一样的粉色梦境。',
    '老钱风': '不靠 logo 说话，静奢里藏着讲究。',
    '汉服': '衣冠华夏，把千年的风雅穿在身上。',
    '洛丽塔': '蕾丝与缎带，甜美如茶的少女梦境。',
    '新中式': '取意不取形，东方美学的当代表达。',
    'JK制服': '藏蓝与百褶，青春里最元气的一页。'
  };
  const BASE_TAGS = STYLES.filter(function (s) { return s !== '全部'; }).map(function (name) {
    return {
      id: 'base-' + name, name: name, desc: TAG_DESC[name] || '分享 ' + name + ' 穿搭灵感。',
      isBase: true, creator: 'OOTD STUDIO', createdAt: ''
    };
  });

  function normalizeTagName(value) {
    return String(value == null ? '' : value)
      .replace(/^#+/, '').trim().replace(/\s+/g, ' ').slice(0, 12);
  }

  function uniqueNames(names) {
    const out = [];
    names.forEach(function (n) { if (n && out.indexOf(n) === -1) out.push(n); });
    return out;
  }

  // 一条内容的所有 tag：显式 tags 数组 + 风格字段 + 单 tag 字段
  // style 也算一个 tag，所以预置穿搭天然归入对应风格社区
  function itemTagNames(item) {
    if (!item) return [];
    const names = [];
    const list = Array.isArray(item.tags) ? item.tags : [];
    list.forEach(function (t) {
      names.push(normalizeTagName(typeof t === 'string' ? t : (t && t.name)));
    });
    if (item.style && item.style !== '全部') names.push(normalizeTagName(item.style));
    if (item.tag) names.push(normalizeTagName(item.tag));
    return uniqueNames(names);
  }

  /* ---------- 精选穿搭（预置内容） ---------- */
  const LOOKS = [
    {
      id: 'L001',
      title: '黑白秩序 · 都市通勤',
      author: 'Mia Chen',
      handle: '@miac',
      avatar: avatar(47),
      image: img('1483985988355-763728e1935b', 900),
      style: '通勤',
      occasion: '通勤',
      season: '秋',
      likes: 1284,
      date: '2 天前',
      note: '用一件廓形西装配直筒牛仔裤，利落又不失松弛感。金属项链是点睛之笔，让基础款瞬间有了态度。',
      tags: ['#通勤穿搭', '#黑白配', '#廓形西装'],
      items: [
        { name: 'Oversized 羊毛西装', brand: 'COS', price: '¥1,690', link: 'https://www.cosstores.com/' },
        { name: '直筒高腰牛仔裤', brand: 'Levi’s', price: '¥699', link: 'https://www.levi.com.cn/' },
        { name: '极简金属项链', brand: 'APM Monaco', price: '¥890', link: 'https://www.apm-monaco.cn/' }
      ],
      comments: [
        { author: 'Lily', avatar: avatar(5), text: '这个比例绝了，西装长度刚好！', date: '1 天前' },
        { author: 'Kiko', avatar: avatar(12), text: '已收藏，周末就去试穿这套。', date: '20 小时前' }
      ]
    },
    {
      id: 'L002',
      title: '酒红街头 · 秋日层次',
      author: '阿 Ray',
      handle: '@rayfits',
      avatar: avatar(12),
      image: img('1515886657613-9f3515b0c78f', 900),
      style: '街头',
      occasion: '日常',
      season: '秋',
      likes: 968,
      date: '3 天前',
      note: '酒红色拉链衫配黑色工装裤，秋天就该有一点浓烈的颜色。帽子压低一点，随手一拍就是氛围感。',
      tags: ['#街头风', '#秋季叠穿', '#工装裤'],
      items: [
        { name: '酒红拉链卫衣', brand: 'Champion', price: '¥599', link: 'https://www.champion.com.cn/' },
        { name: '多口袋工装裤', brand: 'Carhartt WIP', price: '¥1,099', link: 'https://www.carhartt-wip.com/' },
        { name: '帆布棒球帽', brand: 'New Era', price: '¥399', link: 'https://www.neweracap.cn/' }
      ],
      comments: [
        { author: '小北', avatar: avatar(33), text: '酒红太显白了，求卫衣链接！', date: '2 天前' }
      ]
    },
    {
      id: 'L003',
      title: '米白松弛 · 周末咖啡',
      author: 'Yuki',
      handle: '@yuki.daily',
      avatar: avatar(32),
      image: img('1490481651871-ab68de25d43d', 900),
      style: '日系',
      occasion: '日常',
      season: '春',
      likes: 753,
      date: '4 天前',
      note: '米白针织开衫 + 浅蓝牛仔，是最不费力的温柔。配一双乐福鞋，去街角咖啡店刚刚好。',
      tags: ['#日系穿搭', '#针织开衫', '#温柔风'],
      items: [
        { name: '米白羊毛开衫', brand: 'MUJI', price: '¥498', link: 'https://www.muji.com.cn/' },
        { name: '浅色直筒牛仔裤', brand: 'Uniqlo', price: '¥299', link: 'https://www.uniqlo.cn/' },
        { name: '皮质乐福鞋', brand: 'Bata', price: '¥699', link: 'https://www.bata.com.cn/' }
      ],
      comments: []
    },
    {
      id: 'L004',
      title: '全黑机能 · 城市漫游',
      author: 'Leo Wang',
      handle: '@leowang',
      avatar: avatar(15),
      image: img('1539109136881-3be0616acf4b', 900),
      style: '街头',
      occasion: '日常',
      season: '冬',
      likes: 1102,
      date: '5 天前',
      note: '机能风的精髓是轮廓和材质。宽松外套 + 束脚裤 + 厚底靴，全黑也能穿出丰富层次。',
      tags: ['#机能风', '#全黑穿搭', '#厚底靴'],
      items: [
        { name: '多口袋机能夹克', brand: 'Nike', price: '¥1,299', link: 'https://www.nike.com.cn/' },
        { name: '束脚休闲裤', brand: 'Adidas', price: '¥599', link: 'https://www.adidas.com.cn/' },
        { name: '厚底马丁靴', brand: 'Dr. Martens', price: '¥1,499', link: 'https://www.drmartens.com.cn/' }
      ],
      comments: [
        { author: 'Zoe', avatar: avatar(45), text: '靴子链接求一个！', date: '3 天前' }
      ]
    },
    {
      id: 'L005',
      title: '灰调极简 · 高级质感',
      author: 'Sora',
      handle: '@sora.minimal',
      avatar: avatar(44),
      image: img('1469334031218-e382a71b716b', 900),
      style: '极简',
      occasion: '通勤',
      season: '秋',
      likes: 1567,
      date: '1 周前',
      note: '同色系深浅叠穿是极简的高级玩法。灰 + 燕麦色，材质上做文章，比全身黑更有呼吸感。',
      tags: ['#极简主义', '#同色系穿搭', '#高级感'],
      items: [
        { name: '羊毛混纺大衣', brand: 'Massimo Dutti', price: '¥2,290', link: 'https://www.massimodutti.com/' },
        { name: '针织高领打底', brand: 'COS', price: '¥590', link: 'https://www.cosstores.com/' },
        { name: '皮质托特包', brand: 'Charles & Keith', price: '¥799', link: 'https://www.charleskeith.cn/' }
      ],
      comments: [
        { author: 'Nina', avatar: avatar(9), text: '同色系真的显贵，学到了。', date: '5 天前' }
      ]
    },
    {
      id: 'L006',
      title: '复古格纹 · 英伦周末',
      author: '甜筒',
      handle: '@sweetcone',
      avatar: avatar(25),
      image: img('1529139574466-a303027c1d8b', 900),
      style: '复古',
      occasion: '约会',
      season: '秋',
      likes: 842,
      date: '1 周前',
      note: '格纹西装外套配百褶裙，复古又俏皮。棕色系配饰让整体色调更统一，像老电影里走出来的。',
      tags: ['#复古穿搭', '#格纹', '#英伦风'],
      items: [
        { name: '格纹西装外套', brand: 'ZARA', price: '¥899', link: 'https://www.zara.com/cn/' },
        { name: '百褶中长裙', brand: 'H&M', price: '¥399', link: 'https://www2.hm.com/' },
        { name: '棕色乐福鞋', brand: 'Clarks', price: '¥899', link: 'https://www.clarks.com.cn/' }
      ],
      comments: []
    },
    {
      id: 'L007',
      title: '运动混搭 · 活力出街',
      author: 'Kev',
      handle: '@kev.run',
      avatar: avatar(11),
      image: img('1487222477894-8943e31ef7b2', 900),
      style: '运动',
      occasion: '日常',
      season: '夏',
      likes: 655,
      date: '1 周前',
      note: '运动单品混进日常穿搭，宽松短袖 + 骑行短裤 + 老爹鞋，舒服又时髦，城市暴走两万步没问题。',
      tags: ['#运动风', '#混搭', '#老爹鞋'],
      items: [
        { name: '宽松印花短袖', brand: 'Nike', price: '¥399', link: 'https://www.nike.com.cn/' },
        { name: '高腰骑行短裤', brand: 'Lululemon', price: '¥480', link: 'https://www.lululemon.com.cn/' },
        { name: '复古老爹鞋', brand: 'New Balance', price: '¥899', link: 'https://www.newbalance.com.cn/' }
      ],
      comments: []
    },
    {
      id: 'L008',
      title: '丹宁蓝调 · 各式牛仔',
      author: 'Ivy',
      handle: '@ivy.blue',
      avatar: avatar(49),
      image: img('1503342217505-b0a15ec3261c', 900),
      style: '复古',
      occasion: '旅行',
      season: '春',
      likes: 921,
      date: '2 周前',
      note: '牛仔 on 牛仔的穿法今年又回来了。深浅不同的蓝制造层次，配一条细腰带就足够。',
      tags: ['#丹宁穿搭', '#牛仔外套', '#旅行穿搭'],
      items: [
        { name: '复古牛仔外套', brand: 'Levi’s', price: '¥899', link: 'https://www.levi.com.cn/' },
        { name: '直筒牛仔裤', brand: 'Lee', price: '¥699', link: 'https://www.lee.com.cn/' },
        { name: '细皮带', brand: 'Massimo Dutti', price: '¥359', link: 'https://www.massimodutti.com/' }
      ],
      comments: []
    },
    {
      id: 'L009',
      title: '奶油白裙 · 夏日轻盈',
      author: 'Nana',
      handle: '@nana.summer',
      avatar: avatar(20),
      image: img('1445205170230-053b83016050', 900),
      style: '极简',
      occasion: '约会',
      season: '夏',
      likes: 1345,
      date: '2 周前',
      note: '一条剪裁好的白裙就是夏天的全部。棉麻质感透气又有垂坠感，配草编包去海边吧。',
      tags: ['#夏日穿搭', '#白裙子', '#度假风'],
      items: [
        { name: '棉麻吊带长裙', brand: 'ZARA', price: '¥499', link: 'https://www.zara.com/cn/' },
        { name: '草编织托特包', brand: 'H&M', price: '¥199', link: 'https://www2.hm.com/' },
        { name: '细带凉鞋', brand: 'Charles & Keith', price: '¥459', link: 'https://www.charleskeith.cn/' }
      ],
      comments: [
        { author: 'Yoyo', avatar: avatar(28), text: '裙子链接求！想去海边穿。', date: '1 周前' }
      ]
    },
    {
      id: 'L010',
      title: '温柔驼色 · 秋冬氛围',
      author: 'Coco',
      handle: '@coco.style',
      avatar: avatar(26),
      image: img('1525507119028-ed4c629a60a3', 900),
      style: '日系',
      occasion: '日常',
      season: '冬',
      likes: 876,
      date: '3 周前',
      note: '驼色大衣是秋冬永不踩雷的选择。内搭白色高领，围一条格纹围巾，温柔感直接拉满。',
      tags: ['#驼色大衣', '#秋冬穿搭', '#温柔风'],
      items: [
        { name: '驼色羊毛大衣', brand: 'Uniqlo', price: '¥1,299', link: 'https://www.uniqlo.cn/' },
        { name: '白色高领毛衣', brand: 'COS', price: '¥490', link: 'https://www.cosstores.com/' },
        { name: '格纹羊毛围巾', brand: 'MUJI', price: '¥298', link: 'https://www.muji.com.cn/' }
      ],
      comments: []
    },
    {
      id: 'L011',
      title: '条纹法式 · 咖啡馆午后',
      author: 'Amélie',
      handle: '@amelie.p',
      avatar: avatar(43),
      image: img('1485968579580-b6d095142e6e', 900),
      style: '复古',
      occasion: '约会',
      season: '春',
      likes: 712,
      date: '3 周前',
      note: '海魂条纹 + 红色小配饰，法式的松弛感不在于用力，而在于那份漫不经心。',
      tags: ['#法式穿搭', '#条纹', '#复古'],
      items: [
        { name: '条纹针织衫', brand: 'Massimo Dutti', price: '¥590', link: 'https://www.massimodutti.com/' },
        { name: '高腰阔腿裤', brand: 'ZARA', price: '¥459', link: 'https://www.zara.com/cn/' },
        { name: '复古红色手袋', brand: 'Charles & Keith', price: '¥699', link: 'https://www.charleskeith.cn/' }
      ],
      comments: []
    },
    {
      id: 'L012',
      title: '锐舞运动 · 音乐节',
      author: 'Zed',
      handle: '@zed.party',
      avatar: avatar(59),
      image: img('1509631179647-0177331693ae', 900),
      style: '运动',
      occasion: '派对',
      season: '夏',
      likes: 589,
      date: '1 个月前',
      note: '音乐节就要放开了穿！荧光色 + 宽松版型 + 墨镜，舒适和出片两不误。',
      tags: ['#音乐节穿搭', '#荧光色', '#Y2K'],
      items: [
        { name: '荧光色宽松 T 恤', brand: 'Adidas', price: '¥329', link: 'https://www.adidas.com.cn/' },
        { name: '工装短裤', brand: 'Nike', price: '¥449', link: 'https://www.nike.com.cn/' },
        { name: '猫眼墨镜', brand: 'Gentle Monster', price: '¥1,890', link: 'https://www.gentlemonster.com/' }
      ],
      comments: []
    },

    /* ===== 小众风格 ===== */
    {
      id: 'L013',
      title: '千禧辣妹 · Y2K 宣言',
      author: 'Gigi',
      handle: '@gigi2000',
      avatar: avatar(45),
      image: img('1524504388940-b1c1722653e1', 900),
      style: 'Y2K',
      occasion: '派对',
      season: '夏',
      likes: 1420,
      date: '3 天前',
      note: '低腰裤 + 短款上衣 + 彩色墨镜，千禧年的叛逆感回来啦。配饰越夸张越对味，敢穿就是赢。',
      tags: ['#Y2K', '#千禧辣妹', '#复古未来'],
      items: [
        { name: '低腰喇叭牛仔裤', brand: 'ZARA', price: '¥499', link: 'https://www.zara.com/cn/' },
        { name: '短款针织背心', brand: 'H&M', price: '¥199', link: 'https://www2.hm.com/' },
        { name: '炫彩猫眼墨镜', brand: 'Gentle Monster', price: '¥1,690', link: 'https://www.gentlemonster.com/' }
      ],
      comments: []
    },
    {
      id: 'L014',
      title: '赛博机能 · 城市夜行',
      author: 'K.',
      handle: '@k.techwear',
      avatar: avatar(13),
      image: img('1516257980417-6511e5fa03c5', 900),
      style: '机能风',
      occasion: '日常',
      season: '秋',
      likes: 986,
      date: '4 天前',
      note: '机能风的核心是把功能性穿出美感。多口袋马甲 + 防水冲锋衣，黑灰配色里加一条反光细节就够。',
      tags: ['#机能风', '#赛博朋克', '#Techwear'],
      items: [
        { name: '多口袋战术马甲', brand: 'Nike', price: '¥899', link: 'https://www.nike.com.cn/' },
        { name: '防水冲锋衣', brand: 'The North Face', price: '¥2,299', link: 'https://www.thenorthface.com.cn/' },
        { name: '反光机能斜挎包', brand: 'Adidas', price: '¥459', link: 'https://www.adidas.com.cn/' }
      ],
      comments: []
    },
    {
      id: 'L015',
      title: '暗黑美学 · 哥特浪漫',
      author: 'Raven',
      handle: '@raven.noir',
      avatar: avatar(29),
      image: img('1502823403499-6ccfcf4fb453', 900),
      style: '暗黑系',
      occasion: '约会',
      season: '冬',
      likes: 763,
      date: '5 天前',
      note: '全黑不等于沉闷。蕾丝、皮革、金属配件混搭，用材质差异制造层次，暗黑也可以很浪漫。',
      tags: ['#暗黑系', '#哥特', '#AllBlack'],
      items: [
        { name: '黑色蕾丝连衣裙', brand: 'ZARA', price: '¥699', link: 'https://www.zara.com/cn/' },
        { name: '皮质短靴', brand: 'Dr. Martens', price: '¥1,399', link: 'https://www.drmartens.com.cn/' },
        { name: '银色金属项链', brand: 'APM Monaco', price: '¥790', link: 'https://www.apm-monaco.cn/' }
      ],
      comments: []
    },
    {
      id: 'L016',
      title: '山系户外 · 城市逃亡',
      author: 'Trail',
      handle: '@trail.mix',
      avatar: avatar(51),
      image: img('1551632811-561732d1e306', 900),
      style: '山系',
      occasion: '旅行',
      season: '秋',
      likes: 1105,
      date: '6 天前',
      note: '山系穿搭的关键是大地色 + 宽松廓形 + 专业户外单品。冲锋衣配工装裤，周末就往山里跑。',
      tags: ['#山系', '#Gorpcore', '#户外风'],
      items: [
        { name: '拼色冲锋衣', brand: 'The North Face', price: '¥2,499', link: 'https://www.thenorthface.com.cn/' },
        { name: '速干工装长裤', brand: 'Columbia', price: '¥699', link: 'https://www.columbiasportswear.com.cn/' },
        { name: '防滑登山鞋', brand: 'Salomon', price: '¥1,290', link: 'https://www.salomon.com.cn/' }
      ],
      comments: []
    },
    {
      id: 'L017',
      title: '芭蕾美学 · 柔雾粉白',
      author: 'Mimi',
      handle: '@mimi.ballet',
      avatar: avatar(23),
      image: img('1519681393784-d120267933ba', 900),
      style: '芭蕾风',
      occasion: '约会',
      season: '春',
      likes: 1689,
      date: '1 周前',
      note: '芭蕾风的精髓是轻盈和柔软。粉色薄纱裙 + 针织开衫 + 缎面芭蕾鞋，把自己穿成一朵云。',
      tags: ['#芭蕾风', '#Balletcore', '#柔雾粉'],
      items: [
        { name: '薄纱蓬蓬半裙', brand: 'ZARA', price: '¥599', link: 'https://www.zara.com/cn/' },
        { name: '奶油色针织开衫', brand: 'Massimo Dutti', price: '¥790', link: 'https://www.massimodutti.com/' },
        { name: '缎面芭蕾平底鞋', brand: 'Charles & Keith', price: '¥559', link: 'https://www.charleskeith.cn/' }
      ],
      comments: []
    },
    {
      id: 'L018',
      title: '老钱风范 · 静奢午後',
      author: 'Eleanor',
      handle: '@eleanor.oldmoney',
      avatar: avatar(31),
      image: img('1594633312681-425c7b97ccd1', 900),
      style: '老钱风',
      occasion: '通勤',
      season: '秋',
      likes: 2034,
      date: '1 周前',
      note: '老钱风不靠 logo 说话。羊绒、真丝、合身的剪裁才是重点，藏青 + 米白 + 一点金，低调里藏着昂贵。',
      tags: ['#老钱风', '#静奢风', '#OldMoney'],
      items: [
        { name: '羊绒混纺西装外套', brand: 'Massimo Dutti', price: '¥2,590', link: 'https://www.massimodutti.com/' },
        { name: '真丝衬衫', brand: 'COS', price: '¥1,290', link: 'https://www.cosstores.com/' },
        { name: '珍珠耳饰', brand: 'APM Monaco', price: '¥990', link: 'https://www.apm-monaco.cn/' }
      ],
      comments: []
    },

    /* ===== 国风 / 二次元风格 ===== */
    {
      id: 'L019',
      title: '汉唐风华 · 明制日常',
      author: '青禾',
      handle: '@qinghe.hanfu',
      avatar: avatar(43),
      image: img('1539933930546-5d4a5f3c6b0a', 900),
      style: '汉服',
      occasion: '约会',
      season: '春',
      likes: 2310,
      date: '2 天前',
      note: '明制袄裙最适合日常出街，织金马面裙配素色上袄，端庄又不夸张。发簪和团扇是点睛，走在路上回头率超高。',
      tags: ['#汉服', '#明制', '#马面裙'],
      items: [
        { name: '织金马面裙', brand: '汉尚华莲', price: '¥699', link: 'https://s.taobao.com/search?q=' + encodeURIComponent('织金马面裙') },
        { name: '素色立领上袄', brand: '重回汉唐', price: '¥459', link: 'https://s.taobao.com/search?q=' + encodeURIComponent('明制立领上袄') },
        { name: '手工缠花发簪', brand: '如梦霓裳', price: '¥128', link: 'https://s.taobao.com/search?q=' + encodeURIComponent('缠花发簪') }
      ],
      comments: []
    },
    {
      id: 'L020',
      title: '甜心洛丽塔 · 茶会时光',
      author: 'Lolita 酱',
      handle: '@lolitajiang',
      avatar: avatar(48),
      image: img('1515886657613-9f3515b0c78f', 900),
      style: '洛丽塔',
      occasion: '派对',
      season: '春',
      likes: 1876,
      date: '5 天前',
      note: '古典洛丽塔讲究层次感，JSK 吊带裙内搭泡泡袖衬衫，配上波奈特帽和蕾丝袜，甜而不腻的茶会造型就完成啦。',
      tags: ['#洛丽塔', '#Lolita', '#甜系'],
      items: [
        { name: '古典 JSK 吊带裙', brand: '花与珍珠匣', price: '¥1,280', link: 'https://s.taobao.com/search?q=' + encodeURIComponent('古典JSK洛丽塔') },
        { name: '泡泡袖内搭衬衫', brand: 'Baby The Stars Shine Bright', price: '¥899', link: 'https://s.taobao.com/search?q=' + encodeURIComponent('洛丽塔泡泡袖衬衫') },
        { name: '蕾丝波奈特帽', brand: 'Angelic Pretty', price: '¥560', link: 'https://s.taobao.com/search?q=' + encodeURIComponent('洛丽塔波奈特帽') }
      ],
      comments: []
    },
    {
      id: 'L021',
      title: '新中式 · 东方留白',
      author: '砚秋',
      handle: '@yanqiu.cn',
      avatar: avatar(36),
      image: img('1539109136881-3be0616acf4b', 900),
      style: '新中式',
      occasion: '通勤',
      season: '秋',
      likes: 1543,
      date: '6 天前',
      note: '新中式不是把汉服元素堆上身，而是取意不取形。改良盘扣外套配直筒裤，用一块玉石吊坠收住整个气场。',
      tags: ['#新中式', '#东方美学', '#盘扣'],
      items: [
        { name: '改良盘扣西装外套', brand: '密扇', price: '¥1,590', link: 'https://s.taobao.com/search?q=' + encodeURIComponent('新中式盘扣外套') },
        { name: '提花直筒长裤', brand: '江南布衣', price: '¥899', link: 'https://s.taobao.com/search?q=' + encodeURIComponent('新中式提花长裤') },
        { name: '和田玉吊坠', brand: '周大福', price: '¥2,380', link: 'https://s.taobao.com/search?q=' + encodeURIComponent('和田玉吊坠') }
      ],
      comments: []
    },
    {
      id: 'L022',
      title: 'JK 制服 · 青春元气',
      author: '小葵',
      handle: '@xikui.jk',
      avatar: avatar(44),
      image: img('1529139574466-a303027c1d8b', 900),
      style: 'JK制服',
      occasion: '日常',
      season: '夏',
      likes: 2087,
      date: '1 周前',
      note: 'JK 制服的关键是版型和褶皱。西装领 + 百褶裙 + 小腿袜，配色控制在藏蓝和米白，清爽又有元气感。',
      tags: ['#JK制服', '#百褶裙', '#学院风'],
      items: [
        { name: '藏蓝色西装外套', brand: '的中', price: '¥459', link: 'https://s.taobao.com/search?q=' + encodeURIComponent('JK制服西装外套') },
        { name: '正统百褶裙', brand: '梗豆物语', price: '¥329', link: 'https://s.taobao.com/search?q=' + encodeURIComponent('JK百褶裙') },
        { name: '条纹小腿袜', brand: 'NIKKE', price: '¥69', link: 'https://s.taobao.com/search?q=' + encodeURIComponent('JK条纹腿袜') }
      ],
      comments: []
    }
  ];

  /* ---------- 社区话题 ---------- */
  const POSTS = [
    {
      id: 'P001',
      author: '小鹿',
      avatar: avatar(5),
      title: '小个子怎么穿出大气场？分享我的 3 个比例公式',
      content: '155cm 也能穿出两米气场！我的秘诀就三点：高腰线、同色系、露脚踝。高腰裤一定要塞衣角，视觉上腿立刻长 10cm；上下同色系不会切断身材比例；鞋子选和裤子接近的颜色，让腿无限延伸。姐妹们还有什么小个子穿搭技巧，评论区交流一下～',
      category: '穿搭技巧',
      tags: ['通勤', '极简'],
      likes: 326,
      views: 2841,
      date: '2 小时前',
      comments: [
        { author: 'Mia', avatar: avatar(47), text: '同色系真的有用，我 158 亲测有效！', date: '1 小时前' },
        { author: 'Yuki', avatar: avatar(32), text: '补充一个：裙子选高腰 A 字版型也很显高。', date: '40 分钟前' }
      ]
    },
    {
      id: 'P002',
      author: '阿哲',
      avatar: avatar(15),
      title: '求推荐 500 元以内的质感通勤包',
      content: '刚入职，想买一只通勤包，预算 500 以内，能装下 13 寸电脑和日常杂物，风格偏简约低调。看过 Charles & Keith 和 小CK 的几款，但怕皮质不耐看。大家有推荐吗？最好附链接！',
      category: '求推荐',
      tags: ['通勤', '极简'],
      likes: 89,
      views: 1204,
      date: '5 小时前',
      comments: [
        { author: 'Sora', avatar: avatar(44), text: '可以去看看 UBQ 或者古良吉吉，这个价位质感不错。', date: '3 小时前' }
      ]
    },
    {
      id: 'P003',
      author: 'Coco',
      avatar: avatar(26),
      title: '一件驼色大衣的 5 种穿法，秋天不用纠结',
      content: '驼色大衣真的是衣橱里利用率最高的单品。通勤配西装和直筒裤，周末配卫衣和球鞋，约会配针织裙和短靴，旅行配高领和牛仔裤，甚至配运动套装也毫无违和感。一件顶五件，投资一件好的真的很值。',
      category: '灵感讨论',
      tags: ['极简', '日系'],
      likes: 412,
      views: 3690,
      date: '昨天',
      comments: [
        { author: 'Nana', avatar: avatar(20), text: '已收藏！正好想入一件驼色大衣。', date: '20 小时前' },
        { author: 'Kev', avatar: avatar(11), text: '配卫衣球鞋那套很适合我，明天就这么穿。', date: '18 小时前' }
      ]
    },
    {
      id: 'P004',
      author: 'Leo',
      avatar: avatar(12),
      title: '测评｜Dr. Martens 1460 值不值得买？',
      content: '穿了三个月的真实感受：前两周确实磨脚，需要厚袜子磨合期；之后越穿越舒服，鞋底软了很多。搭配方面，配工装裤、直筒牛仔都很稳。唯一缺点是真重，走路久了会累。总结：想要风格感可以入，追求轻便慎入。',
      category: '单品测评',
      tags: ['街头', '复古'],
      likes: 267,
      views: 2103,
      date: '昨天',
      comments: []
    },
    {
      id: 'P005',
      author: 'Ivy',
      avatar: avatar(49),
      title: '牛仔 on 牛仔到底怎么穿才不土？',
      content: '很多人觉得上下都穿牛仔很奇怪，其实是没掌握技巧。关键：上下牛仔要有色差（一深一浅）、材质要有区别（外套硬挺、裤子柔软）、配一条腰带切断。掌握这三点，丹宁套装高级又复古。',
      category: '穿搭技巧',
      tags: ['复古', '街头'],
      likes: 198,
      views: 1678,
      date: '2 天前',
      comments: [
        { author: '甜筒', avatar: avatar(25), text: '色差这点太关键了，之前上下同色像穿了工装。', date: '1 天前' }
      ]
    }
  ];

  /* ---------- 热门单品 ----------
   * link 使用淘宝站内「搜同款」公开搜索入口（无需官方 API 资质，真实可达）。
   * 价格仅作风格参考展示，实际以淘宝搜索结果页为准。
   */
  const tbSearch = function (brand, name) {
    return 'https://s.taobao.com/search?q=' + encodeURIComponent(brand + ' ' + name);
  };
  const HOT_ITEMS = [
    { name: 'Oversized 羊毛西装', brand: 'COS', price: '¥1,690', image: img('1591047139829-d91aecb6caea', 600), link: tbSearch('COS', 'Oversized 羊毛西装'), tag: '本周热门' },
    { name: '复古厚底乐福鞋', brand: 'Charles & Keith', price: '¥799', image: img('1549298916-b41d501d3772', 600), link: tbSearch('Charles & Keith', '复古厚底乐福鞋'), tag: '编辑推荐' },
    { name: '驼色羊毛大衣', brand: 'Uniqlo', price: '¥1,299', image: img('1539533018447-63fcce2678e3', 600), link: tbSearch('优衣库', '驼色羊毛大衣'), tag: '冬季必备' },
    { name: '极简金属项链', brand: 'APM Monaco', price: '¥890', image: img('1617038220319-276d3cfab638', 600), link: tbSearch('APM Monaco', '极简金属项链'), tag: '点睛单品' }
  ];

  /* ---------- 淘宝同款 · 冬季热榜（真实在售数据快照） ----------
   * 数据来源：2026-11-24 公开网页检索（淘宝/天猫商品页、什么值得买等）。
   * 价格为采集时的活动/到手价快照，会随促销波动，仅供选品参考，
   * 点击「去淘宝搜同款」按「品牌 + 款名」跳转淘宝站内搜索获取实时价格。
   */
  const TAOBAO_FINDS = [
    { brand: '海宁以笙', name: '水波纹全羊毛双面呢大衣 加长浴袍款', price: '¥546', platform: '淘宝', sales: '人气款', tag: '静奢高级', image: img('1591047139829-d91aecb6caea', 600) },
    { brand: 'Lily 丽丽', name: '100% 羊毛立领收腰双面呢大衣', price: '¥440', platform: '天猫', sales: '旗舰店', tag: '通勤优选', image: img('1539533018447-63fcce2678e3', 600) },
    { brand: '依好', name: '绵羊毛翻领通勤大衣 25-8059', price: '¥418', platform: '淘宝', sales: '商场同款', tag: '30+通勤', image: img('1544022613-e87ca75a784a', 600) },
    { brand: '夏至夏末', name: '赫本风黑呢双面呢羊毛大衣', price: '¥568', platform: '淘宝', sales: '秋冬爆款', tag: '赫本风', image: img('1594633312681-425c7b97ccd1', 600) },
    { brand: '百丽 Belle', name: '复古厚底加绒马丁靴 E8V1DDD5', price: '¥420', platform: '天猫', sales: '已售1000+', tag: '英伦复古', image: img('1549298916-b41d501d3772', 600) },
    { brand: '星期六 ST&SAT', name: '英伦风厚底美拉德骑士靴', price: '¥264', platform: '天猫', sales: '88VIP', tag: '美拉德', image: img('1520639888713-7851133b1ed0', 600) },
    { brand: '优衣库 UNIQLO', name: '无缝羽绒连帽外套', price: '¥799', platform: '淘宝', sales: '冬季热门', tag: '极寒通勤', image: img('1551028719-00167b16eac5', 600) },
    { brand: '优衣库 UNIQLO', name: '防风摇粒绒拉链外套 486116', price: '¥239', platform: '淘宝', sales: '实用主义', tag: '轻盈保暖', image: img('1591047139829-d91aecb6caea', 600) }
  ];

  /* ---------- 城市坐标表（GCJ-02 火星坐标，供腾讯地图使用） ----------
   * 说明：这里只保存城市中心点，属于公开的地理基准数据。
   * 不采集、不存储、不公开任何个人的精确位置。地图上展示的是
   * 「某城市有 N 套穿搭」的城市级聚合点，而非个人打卡坐标。
   */
  const CITIES = [
    { name: '北京', lat: 39.984104, lng: 116.307503 },
    { name: '上海', lat: 31.230416, lng: 121.473701 },
    { name: '广州', lat: 23.129163, lng: 113.264435 },
    { name: '深圳', lat: 22.543099, lng: 114.057868 },
    { name: '杭州', lat: 30.274085, lng: 120.155070 },
    { name: '成都', lat: 30.572961, lng: 104.066301 },
    { name: '武汉', lat: 30.592759, lng: 114.305393 },
    { name: '西安', lat: 34.341568, lng: 108.940174 },
    { name: '南京', lat: 32.060255, lng: 118.796877 },
    { name: '重庆', lat: 29.563761, lng: 106.550464 },
    { name: '长沙', lat: 28.228209, lng: 112.938814 },
    { name: '厦门', lat: 24.479845, lng: 118.089425 }
  ];

  // 预置穿搭 → 城市映射（仅用于城市级聚合统计）
  const LOOK_CITY = {
    L001: '上海', L002: '北京', L003: '广州', L004: '深圳',
    L005: '杭州', L006: '成都', L007: '武汉', L008: '西安',
    L009: '南京', L010: '重庆', L011: '长沙', L012: '厦门',
    L013: '上海', L014: '深圳', L015: '北京', L016: '成都',
    L017: '杭州', L018: '南京',
    L019: '西安', L020: '广州', L021: '北京', L022: '成都'
  };

  /* ---------- 可搜索的穿搭创作者（演示用户） ---------- */
  // 与 LOOKS 的 author 呼应，登录后可与云端 profiles 合并
  const CREATORS = [
    { id: 'U001', name: 'Mia Chen', handle: '@miac', avatar: avatar(47), bio: '通勤极简主义者 / 用基础款搭出秩序感', style: '极简', city: '上海', looks: 24 },
    { id: 'U002', name: '林小满', handle: '@xiaoman', avatar: avatar(32), bio: '古着爱好者，淘遍城市里的 vintage 小店', style: '复古', city: '成都', looks: 18 },
    { id: 'U003', name: 'Yuki', handle: '@yuki.w', avatar: avatar(45), bio: '日系松弛感 / 记录四季的温柔穿搭', style: '日系', city: '杭州', looks: 31 },
    { id: 'U004', name: '阿哲 Zhe', handle: '@zhe.street', avatar: avatar(12), bio: '街头文化记录者，鞋控 & 叠穿玩家', style: '街头', city: '北京', looks: 15 },
    { id: 'U005', name: 'Sophie Wang', handle: '@sophiew', avatar: avatar(49), bio: '千禧辣妹复古回潮 / Y2K 收藏家', style: 'Y2K', city: '深圳', looks: 22 },
    { id: 'U006', name: '陈屿', handle: '@island.chen', avatar: avatar(15), bio: '山系户外 / 周末逃离城市计划', style: '山系', city: '厦门', looks: 12 },
    { id: 'U007', name: 'Nana', handle: '@nana.ballet', avatar: avatar(44), bio: '芭蕾美学，把柔软穿进日常', style: '芭蕾风', city: '南京', looks: 20 },
    { id: 'U008', name: '老钱先生', handle: '@oldmoney', avatar: avatar(11), bio: '静奢生活提案 / 少而精的衣橱', style: '老钱风', city: '广州', looks: 9 },
    { id: 'U009', name: 'Kiki', handle: '@kiki.tech', avatar: avatar(25), bio: '机能风 & 赛博穿搭，城市夜行者', style: '机能风', city: '重庆', looks: 14 },
    { id: 'U010', name: '周舟', handle: '@zhouzhou', avatar: avatar(60), bio: '暗黑美学，哥特与浪漫的边界', style: '暗黑系', city: '武汉', looks: 11 },
    { id: 'U011', name: '青禾', handle: '@qinghe.hanfu', avatar: avatar(43), bio: '明制汉服日常化，让传统走进街头', style: '汉服', city: '西安', looks: 26 },
    { id: 'U012', name: 'Lolita 酱', handle: '@lolitajiang', avatar: avatar(48), bio: '古典洛丽塔收藏家，甜系茶会常客', style: '洛丽塔', city: '广州', looks: 33 },
    { id: 'U013', name: '砚秋', handle: '@yanqiu.cn', avatar: avatar(36), bio: '新中式改良，取意不取形的东方美学', style: '新中式', city: '北京', looks: 17 },
    { id: 'U014', name: '小葵', handle: '@xikui.jk', avatar: avatar(44), bio: 'JK 制服日常，学院风的元气记录', style: 'JK制服', city: '成都', looks: 21 }
  ];

  /* ---------- 入驻商家与店铺商品（预置内容，未登录也可演示完整购物流程） ---------- */
  const MERCHANTS = [
    {
      id: 'M001', name: '无隅 WUYU', owner: 'Mia Chen', tagline: '把极简穿成一种秩序感',
      description: '从基础款出发，做经得起时间考验的衣服。无隅相信，真正的风格不需要多余装饰。',
      style: '极简', city: '上海', cover: img('1490481651871-ab68de25d43d', 1400),
      avatar: avatar(47), rating: 4.9, followers: 2380, createdAt: ''
    },
    {
      id: 'M002', name: '回潮 VINTAGE CLUB', owner: '林小满', tagline: '淘遍城市角落的旧时光',
      description: '每周从各地收回来的古着，只留下真正有故事的那几件。每一件都是独一份。',
      style: '复古', city: '成都', cover: img('1487222477894-8943e31ef7b2', 1400),
      avatar: avatar(32), rating: 4.8, followers: 1640, createdAt: ''
    },
    {
      id: 'M003', name: '山野计划 FIELD NOTES', owner: '陈屿', tagline: '把山野穿进城市',
      description: '为城市里的周末出逃准备。耐磨、轻量、大地色，让户外和日常之间没有界线。',
      style: '山系', city: '厦门', cover: img('1500534623283-312aade485b7', 1400),
      avatar: avatar(15), rating: 4.9, followers: 1120, createdAt: ''
    },
    {
      id: 'M004', name: '青禾汉服', owner: '青禾', tagline: '让千年的风雅走进日常',
      description: '明制漢服日常化改良，保留传统形制之美，也让穿着变得轻松。',
      style: '汉服', city: '西安', cover: img('1539109136881-3be0616acf4b', 1400),
      avatar: avatar(43), rating: 4.9, followers: 3120, createdAt: ''
    },
    {
      id: 'M005', name: '芭蕾日记 BALLET DIARY', owner: 'Nana', tagline: '把柔软穿进每一天',
      description: '芭蕾美学爱好者的私藏清单。薄纱、缎带和低饱和色，给日常留一点轻盈。',
      style: '芭蕾风', city: '南京', cover: img('1515886657613-9f3515b0c78f', 1400),
      avatar: avatar(44), rating: 4.7, followers: 980, createdAt: ''
    }
  ];

  const SHOP_PRODUCTS = [
    { id: 'P001', shopId: 'M001', name: '双面羊毛廓形大衣', brand: '无隅 WUYU', price: 1280, originalPrice: 1680, image: img('1539533018447-63fcce2678e3', 900), category: '外套', style: '极简', stock: 12, sold: 86, description: '90% 羊毛双面呢，无衬里工艺，落肩廓形。' },
    { id: 'P002', shopId: 'M001', name: '重磅真丝直筒衬衫', brand: '无隅 WUYU', price: 468, originalPrice: 599, image: img('1594633312681-425c7b97ccd1', 900), category: '上衣', style: '极简', stock: 24, sold: 132, description: '哑光真丝，自然垂坠，单穿或叠穿都利落。' },
    { id: 'P003', shopId: 'M001', name: '极简结构托特包', brand: '无隅 WUYU', price: 599, originalPrice: 0, image: img('1548036328-c9fa89d128fa', 900), category: '包袋', style: '极简', stock: 8, sold: 41, description: '头层牛皮，无 logo 设计，可容纳 14 寸电脑。' },
    { id: 'P004', shopId: 'M002', name: '90s 美式复古牛仔外套', brand: '回潮 VINTAGE CLUB', price: 389, originalPrice: 520, image: img('1544022613-e87ca75a784a', 900), category: '外套', style: '复古', stock: 3, sold: 27, description: '单件古着，水洗做旧，尺码 M。' },
    { id: 'P005', shopId: 'M002', name: '印花真丝方巾', brand: '回潮 VINTAGE CLUB', price: 168, originalPrice: 220, image: img('1601924994987-69e26d50dc26', 900), category: '配饰', style: '复古', stock: 15, sold: 64, description: '1980 年代收藏款，手工卷边。' },
    { id: 'P006', shopId: 'M002', name: '复古麂皮短靴', brand: '回潮 VINTAGE CLUB', price: 459, originalPrice: 0, image: img('1543163521-1bf539c55dd2', 900), category: '鞋履', style: '复古', stock: 6, sold: 33, description: '柔软麂皮，方跟 4cm，复古棕。' },
    { id: 'P007', shopId: 'M003', name: '轻量防风冲锋衣', brand: '山野计划 FIELD NOTES', price: 698, originalPrice: 899, image: img('1551632811-561732d1e306', 900), category: '外套', style: '山系', stock: 18, sold: 95, description: '三层压胶，防水 10000mm，可收纳自带袋。' },
    { id: 'P008', shopId: 'M003', name: '大地色抓绒马甲', brand: '山野计划 FIELD NOTES', price: 329, originalPrice: 0, image: img('1591047139829-d91aecb6caea', 900), category: '上衣', style: '山系', stock: 22, sold: 71, description: '细抓绒，轻量保暖，适合城市与山间叠穿。' },
    { id: 'P009', shopId: 'M003', name: '多口袋工装长裤', brand: '山野计划 FIELD NOTES', price: 399, originalPrice: 499, image: img('1519681393784-d120267933ba', 900), category: '下装', style: '山系', stock: 14, sold: 58, description: '弹力尼龙，立体剪裁，六个实用口袋。' },
    { id: 'P010', shopId: 'M004', name: '明制立领对襟袄', brand: '青禾汉服', price: 568, originalPrice: 728, image: img('1520639888713-7851133b1ed0', 900), category: '连衣裙', style: '汉服', stock: 9, sold: 146, description: '织锦缎面料，日常改良版型，可通勤穿着。' },
    { id: 'P011', shopId: 'M004', name: '手工绒花发簪', brand: '青禾汉服', price: 128, originalPrice: 0, image: img('1502823403499-6ccfcf4fb453', 900), category: '配饰', style: '汉服', stock: 30, sold: 208, description: '非遗手艺，蚕丝线手工制作，颜色可定制。' },
    { id: 'P012', shopId: 'M004', name: '马面裙 · 秋日纹样', brand: '青禾汉服', price: 498, originalPrice: 638, image: img('1617038220319-276d3cfab638', 900), category: '下装', style: '汉服', stock: 11, sold: 173, description: '改良褶裥，侧边口袋，日常也方便。' },
    { id: 'P013', shopId: 'M005', name: '芭蕾缎带玛丽珍鞋', brand: '芭蕾日记 BALLET DIARY', price: 388, originalPrice: 468, image: img('1549298916-b41d501d3772', 900), category: '鞋履', style: '芭蕾风', stock: 16, sold: 89, description: '软牛皮，可拆缎带，圆头低跟。' },
    { id: 'P014', shopId: 'M005', name: '薄纱蝴蝶结半裙', brand: '芭蕾日记 BALLET DIARY', price: 329, originalPrice: 0, image: img('1551028719-00167b16eac5', 900), category: '下装', style: '芭蕾风', stock: 13, sold: 52, description: '两层网纱，腰间手工蝴蝶结，粉雾色。' },
    { id: 'P015', shopId: 'M005', name: '珍珠珍珠发夹套装', brand: '芭蕾日记 BALLET DIARY', price: 98, originalPrice: 138, image: img('1524504388940-b1c1722653e1', 900), category: '配饰', style: '芭蕾风', stock: 40, sold: 121, description: '三件一组，淡水珍珠与缎带组合。' }
  ];

  /* ---------- localStorage 工具 ---------- */
  const KEYS = {
    looks: 'ootd_user_looks',
    likes: 'ootd_likes',
    saves: 'ootd_saves',
    lookComments: 'ootd_look_comments',
    posts: 'ootd_user_posts',
    postComments: 'ootd_post_comments',
    userCity: 'ootd_user_city', // 仅存城市名，不存精确坐标
    following: 'ootd_following', // 本地关注的用户 ID 列表（未登录时兜底）
    tags: 'ootd_community_tags', // 用户自建的社区标签
    merchants: 'ootd_merchants', // 用户入驻的店铺
    products: 'ootd_shop_products', // 用户上架的商品
    cart: 'ootd_cart_items', // 购物车
    orders: 'ootd_orders', // 订单
    activities: 'ootd_shop_activities', // 店铺活动
    merchantSession: 'ootd_merchant_session', // 当前登录的商家身份（演示用）
    bodyProfile: 'ootd_body_profile' // 3D 人台身材比例档案
  };

  // 身材比例默认值（单位 cm），3D 人台按这些值绘制
  const DEFAULT_BODY = {
    gender: '女',     // 性别：女 / 男（人台体型不同）
    height: 165,      // 身高
    weight: 52,       // 体重
    shoulder: 39,     // 肩宽
    bust: 86,         // 胸围
    waist: 66,        // 腰围
    hip: 92,          // 臀围
    leg: 88,          // 腿长（占身高比例用）
    preset: '标准'    // 体型预设名
  };

  // 预置店铺活动（演示数据，未登录也能看到活动氛围）
  const SEED_ACTIVITIES = [
    { id: 'A001', shopId: 'M001', title: '极简衣橱 · 秋季上新', type: '上新', badge: 'NEW', summary: '基础款全面补货，用秩序感开启新一季。', start: '2026-09-01', end: '2026-12-31', hot: true },
    { id: 'A002', shopId: 'M001', title: '满 800 减 100', type: '满减', badge: 'SALE', summary: '全场单品可叠加，会员再享 95 折。', start: '2026-11-01', end: '2026-12-15', hot: true },
    { id: 'A003', shopId: 'M002', title: '复古狂欢周', type: '折扣', badge: '7折', summary: '精选古着单品限时 7 折，一件也是批发价。', start: '2026-11-10', end: '2026-11-30', hot: false },
    { id: 'A004', shopId: 'M003', title: '山野户外节', type: '满赠', badge: 'GIFT', summary: '满 500 赠户外收纳袋，数量有限。', start: '2026-10-20', end: '2026-12-20', hot: false },
    { id: 'A005', shopId: 'M004', title: '汉服冬日雅集', type: '上新', badge: 'NEW', summary: '冬季新款汉服上线，满 600 减 80。', start: '2026-11-01', end: '2027-01-31', hot: false },
    { id: 'A006', shopId: 'M005', title: '芭蕾风限时特惠', type: '折扣', badge: '8折', summary: '缎带系列限时 8 折，柔软过冬。', start: '2026-11-15', end: '2026-12-31', hot: false }
  ];

  function read(key, fallback) {
    try {
      const raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function toggleInArray(key, id) {
    const arr = read(key, []);
    const i = arr.indexOf(id);
    if (i > -1) arr.splice(i, 1);
    else arr.push(id);
    write(key, arr);
    return i === -1; // true 表示新增（已点赞/已收藏）
  }

  // 价格既可能是数字，也可能是「¥1,280」这样的展示字符串，统一转数字
  function parsePrice(value) {
    if (typeof value === 'number') return isFinite(value) ? value : 0;
    const n = parseFloat(String(value == null ? '' : value).replace(/[^\d.]/g, ''));
    return isFinite(n) ? n : 0;
  }

  function formatPrice(value) {
    const n = Number(value) || 0;
    return '¥' + n.toFixed(2).replace(/\.00$/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  // 云端行按 id 覆盖本地行，保留本地独有记录（例如未登录时创建的演示店铺）
  function mergeRows(key, rows, mapFn) {
    const current = read(key, []);
    if (!Array.isArray(rows)) return current;
    const byId = {};
    current.forEach(function (r) { if (r && r.id != null) byId[String(r.id)] = r; });
    rows.forEach(function (r) {
      const item = mapFn(r);
      if (item && item.id) byId[String(item.id)] = item;
    });
    const all = Object.keys(byId).map(function (k) { return byId[k]; });
    write(key, all);
    return all;
  }

  /* ---------- 社区标签的本地持久化 ---------- */
  function readCustomTags() {
    const list = read(KEYS.tags, []);
    return Array.isArray(list) ? list : [];
  }

  function isBaseTagName(name) {
    return BASE_TAGS.some(function (t) { return t.name === name; });
  }

  function getAllTags() {
    const custom = readCustomTags().filter(function (t) {
      return t && t.name && !isBaseTagName(t.name);
    });
    return BASE_TAGS.concat(custom);
  }

  function addCustomTag(input) {
    const name = normalizeTagName(input && input.name);
    if (!name) return { ok: false, error: '请输入标签名称' };
    if (name === '全部') return { ok: false, error: '这个名称不能使用' };
    if (getAllTags().some(function (t) { return t.name === name; })) {
      return { ok: false, error: '「' + name + '」社区已经存在' };
    }
    const tag = {
      id: (input && input.id) || ('T' + Date.now() + Math.floor(Math.random() * 900 + 100)),
      name: name,
      desc: String((input && input.desc) || '').trim().slice(0, 60),
      isBase: false,
      creator: (input && input.creator) || '我',
      createdAt: (input && input.createdAt) || new Date().toISOString()
    };
    const custom = readCustomTags();
    custom.unshift(tag);
    return write(KEYS.tags, custom) ? { ok: true, tag: tag } : { ok: false, error: '保存失败，请检查浏览器存储' };
  }

  function removeCustomTag(id) {
    const custom = readCustomTags().filter(function (t) { return t.id !== id; });
    return write(KEYS.tags, custom) ? { ok: true } : { ok: false, error: '删除失败' };
  }

  // 云端 tags 行 → 本地标签；同名标签按云端数据更新
  function mergeCustomTags(rows) {
    if (!Array.isArray(rows)) return getAllTags();
    const byName = {};
    readCustomTags().forEach(function (t) { if (t && t.name) byName[t.name] = t; });
    rows.forEach(function (r) {
      const name = normalizeTagName(r.name);
      if (!name || name === '全部' || isBaseTagName(name)) return;
      byName[name] = {
        id: r.id || ('C-' + name),
        name: name,
        desc: r.description || r.desc || '',
        isBase: false,
        creator: r.creator_name || r.creator || '社区成员',
        createdAt: r.created_at || r.createdAt || ''
      };
    });
    write(KEYS.tags, Object.keys(byName).map(function (k) { return byName[k]; }));
    return getAllTags();
  }

  /* ---------- 对外 API ---------- */
  const Data = {
    STYLES: STYLES,
    OCCASIONS: OCCASIONS,
    SEASONS: SEASONS,
    HeroImage: img('1483985988355-763728e1935b', 1920),
    BannerImage: img('1445205170230-053b83016050', 1400),

    // 获取全部穿搭（预置 + 用户发布，用户发布排前面）
    // 为每条穿搭补上 city 字段（预置取映射表，用户发布取自身记录）
    getLooks: function () {
      const userLooks = read(KEYS.looks, []);
      const all = userLooks.concat(LOOKS);
      return all.map(function (l) {
        if (l.city) return l;
        return Object.assign({}, l, { city: LOOK_CITY[l.id] || '' });
      });
    },

    /* ---------- 同城 / 位置相关 ---------- */
    CITIES: CITIES,

    // 全部城市名
    getCities: function () {
      return CITIES.map(function (c) { return c.name; });
    },

    // 按城市筛选穿搭；city 为 '全部' 或空时返回全部
    getLooksByCity: function (city) {
      if (!city || city === '全部') return this.getLooks();
      return this.getLooks().filter(function (l) { return l.city === city; });
    },

    // 城市聚合：每个城市有多少套穿搭 [{name, lat, lng, count}]
    getCityStats: function () {
      const looks = this.getLooks();
      return CITIES.map(function (c) {
        const count = looks.filter(function (l) { return l.city === c.name; }).length;
        return { name: c.name, lat: c.lat, lng: c.lng, count: count };
      }).filter(function (c) { return c.count > 0; });
    },

    getCityCoords: function (name) {
      return CITIES.find(function (c) { return c.name === name; }) || null;
    },

    // 用户当前城市仅存本地，且只存城市名，不存精确经纬度
    getUserCity: function () { return read(KEYS.userCity, ''); },
    setUserCity: function (name) { return write(KEYS.userCity, name); },

    getLookById: function (id) {
      return this.getLooks().find(function (l) { return l.id === id; }) || null;
    },

    addLook: function (look) {
      const userLooks = read(KEYS.looks, []);
      userLooks.unshift(look);
      return write(KEYS.looks, userLooks);
    },

    // 获取社区帖子（预置 + 用户发布）
    getPosts: function () {
      const userPosts = read(KEYS.posts, []);
      return userPosts.concat(POSTS);
    },

    addPost: function (post) {
      const userPosts = read(KEYS.posts, []);
      userPosts.unshift(post);
      return write(KEYS.posts, userPosts);
    },

    // 点赞 / 收藏：返回切换后的状态
    toggleLike: function (id) { return toggleInArray(KEYS.likes, id); },
    toggleSave: function (id) { return toggleInArray(KEYS.saves, id); },
    isLiked: function (id) { return read(KEYS.likes, []).indexOf(id) > -1; },
    isSaved: function (id) { return read(KEYS.saves, []).indexOf(id) > -1; },

    // 评论：用户新增的评论覆盖在预置评论之上
    getLookComments: function (id) {
      const all = read(KEYS.lookComments, {});
      return (all[id] || []).concat(
        (LOOKS.find(function (l) { return l.id === id; }) || {}).comments || []
      );
    },
    addLookComment: function (id, comment) {
      const all = read(KEYS.lookComments, {});
      if (!all[id]) all[id] = [];
      all[id].unshift(comment);
      return write(KEYS.lookComments, all);
    },

    getPostComments: function (id) {
      const all = read(KEYS.postComments, {});
      return (all[id] || []).concat(
        (POSTS.find(function (p) { return p.id === id; }) || {}).comments || []
      );
    },
    addPostComment: function (id, comment) {
      const all = read(KEYS.postComments, {});
      if (!all[id]) all[id] = [];
      all[id].unshift(comment);
      return write(KEYS.postComments, all);
    },

    getHotItems: function () { return HOT_ITEMS; },
    getTaobaoFinds: function () { return TAOBAO_FINDS; },

    /* ---------- 社区标签：基础风格 + 自建标签，一条内容可打多个 tag ---------- */
    getTags: function () { return getAllTags(); },
    getTagNames: function () { return getAllTags().map(function (t) { return t.name; }); },
    normalizeTagName: normalizeTagName,
    itemTagNames: itemTagNames,
    addTag: addCustomTag,
    removeTag: removeCustomTag,
    mergeCloudTags: mergeCustomTags,

    getLooksByTag: function (tag) {
      const n = normalizeTagName(tag);
      return this.getLooks().filter(function (l) { return itemTagNames(l).indexOf(n) > -1; });
    },

    getPostsByTag: function (tag) {
      const n = normalizeTagName(tag);
      return this.getPosts().filter(function (p) { return itemTagNames(p).indexOf(n) > -1; });
    },

    getTagStats: function (tag) {
      const n = normalizeTagName(tag);
      const looks = this.getLooks().filter(function (l) { return itemTagNames(l).indexOf(n) > -1; });
      const posts = this.getPosts().filter(function (p) { return itemTagNames(p).indexOf(n) > -1; });
      return { looks: looks.length, posts: posts.length, total: looks.length + posts.length };
    },

    // 给穿搭 / 话题追加 tag（去重），返回规范化后的 tag 名数组
    withTags: function (baseTags, extraTags) {
      return uniqueNames((baseTags || []).concat(extraTags || []).map(normalizeTagName));
    },

    /* ---------- 用户搜索与关注（本地演示数据） ---------- */
    // 搜索创作者：按名字、handle、简介、风格、城市匹配
    searchCreators: function (q) {
      const key = String(q || '').trim().toLowerCase();
      if (!key) return CREATORS.slice();
      return CREATORS.filter(function (u) {
        return [u.name, u.handle, u.bio, u.style, u.city].join(' ').toLowerCase().indexOf(key) > -1;
      });
    },
    getCreator: function (id) {
      return CREATORS.find(function (u) { return u.id === id; }) || null;
    },
    // 本地关注列表（未登录兜底）
    getFollowing: function () { return read(KEYS.following, []); },
    isFollowing: function (id) { return this.getFollowing().indexOf(id) > -1; },
    toggleFollowing: function (id) {
      const all = this.getFollowing();
      const at = all.indexOf(id);
      if (at > -1) all.splice(at, 1); else all.push(id);
      write(KEYS.following, all);
      return at === -1; // 返回是否变为「已关注」
    },

    /* ---------- 商家入驻 / 店铺商品（本地兜底，未登录也能演示） ---------- */
    getMerchants: function () {
      return read(KEYS.merchants, []).concat(MERCHANTS);
    },
    getMerchant: function (id) {
      if (!id) return null;
      return this.getMerchants().find(function (m) { return String(m.id) === String(id); }) || null;
    },
    addMerchant: function (m) {
      const all = read(KEYS.merchants, []);
      all.unshift(m);
      return write(KEYS.merchants, all) ? { ok: true, merchant: m } : { ok: false, error: '保存店铺失败' };
    },
    updateMerchant: function (id, patch) {
      const all = read(KEYS.merchants, []);
      const at = all.findIndex(function (m) { return String(m.id) === String(id); });
      if (at === -1) return { ok: false, error: '只能管理自己的店铺' };
      all[at] = Object.assign({}, all[at], patch);
      return write(KEYS.merchants, all) ? { ok: true, merchant: all[at] } : { ok: false, error: '更新店铺失败' };
    },
    getShopProducts: function (shopId) {
      // 预置商品与老数据没有平面图时，用主图兜底，保证试穿始终有图可用
      const all = read(KEYS.products, []).concat(SHOP_PRODUCTS).map(function (p) {
        return p.flatImage ? p : Object.assign({}, p, { flatImage: p.image || '' });
      });
      if (!shopId || shopId === '全部') return all;
      return all.filter(function (p) { return String(p.shopId) === String(shopId); });
    },
    getShopProduct: function (id) {
      if (!id) return null;
      return this.getShopProducts().find(function (p) { return String(p.id) === String(id); }) || null;
    },
    addShopProduct: function (p) {
      const all = read(KEYS.products, []);
      all.unshift(p);
      return write(KEYS.products, all) ? { ok: true, product: p } : { ok: false, error: '保存商品失败' };
    },
    deleteShopProduct: function (id) {
      const all = read(KEYS.products, []).filter(function (p) { return String(p.id) !== String(id); });
      return write(KEYS.products, all) ? { ok: true } : { ok: false, error: '删除商品失败' };
    },
    updateShopProduct: function (id, patch) {
      const all = read(KEYS.products, []);
      const at = all.findIndex(function (p) { return String(p.id) === String(id); });
      if (at === -1) return { ok: false, error: '只能修改自己上架的商品' };
      all[at] = Object.assign({}, all[at], patch);
      return write(KEYS.products, all) ? { ok: true, product: all[at] } : { ok: false, error: '保存商品失败' };
    },

    /* ---------- 商家登录会话（演示：本地记住当前商家身份） ---------- */
    getMerchantSession: function () { return read(KEYS.merchantSession, null); },
    setMerchantSession: function (session) {
      return write(KEYS.merchantSession, session) ? { ok: true } : { ok: false, error: '保存商家登录状态失败' };
    },
    clearMerchantSession: function () { return write(KEYS.merchantSession, null); },

    /* ---------- 身材比例档案：3D 人台试穿（本地兜底） ---------- */
    getBodyProfile: function () {
      const saved = read(KEYS.bodyProfile, null);
      return saved ? Object.assign({}, DEFAULT_BODY, saved) : Object.assign({}, DEFAULT_BODY);
    },
    saveBodyProfile: function (profile) {
      const clean = {};
      Object.keys(DEFAULT_BODY).forEach(function (k) {
        let v = profile && profile[k] != null ? profile[k] : DEFAULT_BODY[k];
        if (k === 'preset') v = String(v).slice(0, 20);
        else if (k === 'gender') v = String(v) === '男' ? '男' : '女';
        else v = Math.max(0, Math.min(300, Number(v) || DEFAULT_BODY[k]));
        clean[k] = v;
      });
      return write(KEYS.bodyProfile, clean) ? { ok: true, profile: clean } : { ok: false, error: '保存身材比例失败' };
    },
    mergeCloudBodyProfile: function (row) {
      if (!row) return null;
      const clean = {
        gender: String(row.gender) === '男' ? '男' : '女',
        height: Number(row.height) || DEFAULT_BODY.height,
        weight: Number(row.weight) || DEFAULT_BODY.weight,
        shoulder: Number(row.shoulder) || DEFAULT_BODY.shoulder,
        bust: Number(row.bust) || DEFAULT_BODY.bust,
        waist: Number(row.waist) || DEFAULT_BODY.waist,
        hip: Number(row.hip) || DEFAULT_BODY.hip,
        leg: Number(row.leg) || DEFAULT_BODY.leg,
        preset: row.preset || DEFAULT_BODY.preset,
        updatedAt: row.updated_at || ''
      };
      write(KEYS.bodyProfile, clean);
      return clean;
    },

    // 注销账号：清除本机所有 OOTD 数据（含演示数据），让账号回到全新状态
    clearAllLocalData: function () {
      const prefix = 'ootd_';
      try {
        const keys = [];
        for (let i = 0; i < global.localStorage.length; i++) {
          const k = global.localStorage.key(i);
          if (k && k.indexOf(prefix) === 0) keys.push(k);
        }
        keys.forEach(function (k) { global.localStorage.removeItem(k); });
        return { ok: true, removed: keys.length };
      } catch (e) {
        return { ok: false, error: '清除本地数据失败' };
      }
    },

    /* ---------- 店铺活动（本地兜底 + 预置） ---------- */
    getActivities: function (shopId) {
      const all = read(KEYS.activities, []).concat(SEED_ACTIVITIES);
      if (!shopId || shopId === '全部') return all;
      return all.filter(function (a) { return String(a.shopId) === String(shopId); });
    },
    getActivity: function (id) {
      if (!id) return null;
      return this.getActivities().find(function (a) { return String(a.id) === String(id); }) || null;
    },
    addActivity: function (a) {
      const all = read(KEYS.activities, []);
      all.unshift(a);
      return write(KEYS.activities, all) ? { ok: true, activity: a } : { ok: false, error: '保存活动失败' };
    },
    updateActivity: function (id, patch) {
      const all = read(KEYS.activities, []);
      const at = all.findIndex(function (a) { return String(a.id) === String(id); });
      if (at === -1) return { ok: false, error: '只能修改自己创建的活动' };
      all[at] = Object.assign({}, all[at], patch);
      return write(KEYS.activities, all) ? { ok: true, activity: all[at] } : { ok: false, error: '更新活动失败' };
    },
    deleteActivity: function (id) {
      const all = read(KEYS.activities, []).filter(function (a) { return String(a.id) !== String(id); });
      return write(KEYS.activities, all) ? { ok: true } : { ok: false, error: '删除活动失败' };
    },
    // 活动是否在有效期内
    activityIsLive: function (a) {
      if (!a) return false;
      const today = new Date().toISOString().slice(0, 10);
      if (a.start && String(a.start) > today) return false;
      if (a.end && String(a.end) < today) return false;
      return true;
    },
    // 活动应用到商品的折扣价：返回 { price, original, activity }；无有效活动则原价
    priceWithActivity: function (product, activities) {
      const base = parsePrice(product && product.price);
      const list = (activities || []).filter(this.activityIsLive);
      const hit = list.find(function (a) { return String(a.type) === '折扣' && Number(a.percent) > 0 && Number(a.percent) < 10; });
      if (!hit) return { price: base, original: parsePrice(product && product.originalPrice), activity: null };
      const price = Math.round(base * (Number(hit.percent) / 10) * 100) / 100;
      return { price: price, original: base, activity: hit };
    },

    /* ---------- 购物车 ---------- */
    getCart: function () {
      const list = read(KEYS.cart, []);
      return Array.isArray(list) ? list : [];
    },
    addToCart: function (product, qty) {
      if (!product || !product.id) return { ok: false, error: '商品信息不完整' };
      const n = Math.max(1, Math.min(99, Number(qty) || 1));
      const all = this.getCart();
      const at = all.findIndex(function (x) { return String(x.id) === String(product.id); });
      const stock = product.stock != null ? Number(product.stock) : 99;
      if (at > -1) {
        const next = Math.min(stock || 99, Number(all[at].qty || 1) + n);
        all[at].qty = next;
        all[at].selected = true;
      } else {
        all.push({
          id: String(product.id),
          shopId: String(product.shopId || ''),
          shopName: product.shopName || '',
          name: String(product.name || '').slice(0, 80),
          brand: String(product.brand || '').slice(0, 40),
          price: parsePrice(product.price),
          image: String(product.image || ''),
          flatImage: String(product.flatImage || ''),
          qty: Math.min(stock || 99, n),
          stock: stock,
          selected: true
        });
      }
      return write(KEYS.cart, all) ? { ok: true, count: this.getCartCount() } : { ok: false, error: '加入购物车失败' };
    },
    setCartQty: function (id, qty) {
      const all = this.getCart();
      const item = all.find(function (x) { return String(x.id) === String(id); });
      if (!item) return { ok: false, error: '商品不在购物车中' };
      const n = Number(qty);
      if (!isFinite(n) || n <= 0) return this.removeFromCart(id);
      item.qty = Math.max(1, Math.min(Number(item.stock) || 99, Math.floor(n)));
      return write(KEYS.cart, all) ? { ok: true } : { ok: false, error: '更新数量失败' };
    },
    removeFromCart: function (id) {
      const all = this.getCart().filter(function (x) { return String(x.id) !== String(id); });
      return write(KEYS.cart, all) ? { ok: true } : { ok: false, error: '移除失败' };
    },
    toggleCartSelected: function (id) {
      const all = this.getCart();
      const item = all.find(function (x) { return String(x.id) === String(id); });
      if (!item) return { ok: false, error: '商品不在购物车中' };
      item.selected = !item.selected;
      return write(KEYS.cart, all) ? { ok: true, selected: item.selected } : { ok: false, error: '操作失败' };
    },
    selectAllCart: function (value) {
      const all = this.getCart().map(function (x) { return Object.assign({}, x, { selected: !!value }); });
      return write(KEYS.cart, all) ? { ok: true } : { ok: false, error: '操作失败' };
    },
    clearCart: function () { return write(KEYS.cart, []); },
    replaceCart: function (items) {
      return write(KEYS.cart, Array.isArray(items) ? items : []);
    },
    getCartCount: function () {
      return this.getCart().reduce(function (s, x) { return s + (Number(x.qty) || 0); }, 0);
    },
    getCartTotal: function () {
      return this.getCart().reduce(function (s, x) {
        return s + (x.selected ? (Number(x.price) || 0) * (Number(x.qty) || 0) : 0);
      }, 0);
    },
    formatPrice: formatPrice,
    parsePrice: parsePrice,

    /* ---------- 订单 ---------- */
    getOrders: function () { return read(KEYS.orders, []); },
    addOrder: function (order) {
      const all = read(KEYS.orders, []);
      all.unshift(order);
      return write(KEYS.orders, all) ? { ok: true, order: order } : { ok: false, error: '订单保存失败' };
    },
    getOrderById: function (id) {
      return this.getOrders().find(function (o) { return String(o.id) === String(id); }) || null;
    },
    getOrdersByShop: function (shopId) {
      const id = String(shopId);
      return this.getOrders().filter(function (o) {
        return (o.shopIds || []).some(function (s) { return String(s) === id; });
      });
    },

    /* ---------- 云端数据合并（与本地预置按 id 覆盖） ---------- */
    mergeCloudMerchants: function (rows) {
      return mergeRows(KEYS.merchants, rows, function (r) {
        return {
          id: String(r.id), name: r.name || '未命名店铺', owner: r.creator_name || r.owner || '主理人',
          ownerId: r.owner_id || '', tagline: r.tagline || '', description: r.description || '',
          style: r.style || '极简', city: r.city || '', cover: r.cover || '', avatar: r.avatar || '',
          rating: Number(r.rating) || 5, followers: Number(r.followers) || 0,
          createdAt: r.created_at || ''
        };
      });
    },
    mergeCloudProducts: function (rows) {
      return mergeRows(KEYS.products, rows, function (r) {
        return {
          id: String(r.id), shopId: String(r.merchant_id || ''), name: r.name || '',
          brand: r.brand || '', price: parsePrice(r.price), originalPrice: parsePrice(r.original_price),
          image: r.image || '', flatImage: r.flat_image || '', category: r.category || '其他', style: r.style || '',
          stock: Number(r.stock) || 0, sold: Number(r.sold) || 0, description: r.description || '',
          createdAt: r.created_at || ''
        };
      });
    },
    mergeCloudOrders: function (rows) {
      return mergeRows(KEYS.orders, rows, function (r) {
        return {
          id: String(r.order_no || r.id), orderNo: r.order_no || String(r.id),
          items: Array.isArray(r.items) ? r.items : [], amount: parsePrice(r.amount),
          shipping: parsePrice(r.shipping), status: r.status || 'paid', payment: r.payment || '',
          address: r.address || {}, buyer: r.buyer || '', buyerId: r.user_id || '',
          shopIds: Array.isArray(r.shop_ids) ? r.shop_ids : (Array.isArray(r.merchant_ids) ? r.merchant_ids : []),
          createdAt: r.created_at || ''
        };
      });
    },
    mergeCloudActivities: function (rows) {
      return mergeRows(KEYS.activities, rows, function (r) {
        return {
          id: String(r.id), shopId: String(r.merchant_id || ''), title: r.title || '',
          type: r.type || '上新', badge: r.badge || '', summary: r.summary || r.description || '',
          start: r.start_date || '', end: r.end_date || '', percent: Number(r.percent) || 0,
          image: r.image || '', ownerId: r.owner_id || '', createdAt: r.created_at || ''
        };
      });
    }
  };

  global.OOTDData = Data;
})(window);
