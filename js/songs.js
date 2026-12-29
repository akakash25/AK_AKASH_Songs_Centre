const MUSIC_BASE_URL = './music/';

const RAW_TRACKS = [
  {
    id: 1,
    title: 'Yendi Vittu Pona',
    movie: 'Dragon',
    singer: 'Silambarasan TR',
    file: 'yendi vitu pona.mp3',
    mood: 'Soulful',
    special: true,
    gradient: 'linear-gradient(135deg, #0ea5e9, #1e3a8a)'
  },
  {
    id: 2,
    title: 'Ennodu Nee Irundhaal',
    movie: 'I',
    singer: 'Sid Sriram, Sunitha Sarathy',
    file: 'ennodu nee irundhal.mp3',
    mood: 'Romantic',
    special: true,
    gradient: 'linear-gradient(135deg, #38bdf8, #312e81)'
  },
  {
    id: 3,
    title: 'Kadhal Oru Aagayam',
    movie: 'Imaikkaa Nodigal',
    singer: 'Teejay, Al-Rufian',
    file: 'kaadhal oru aagayam.mp3',
    mood: 'Chill',
    special: false,
    gradient: 'linear-gradient(135deg, #0284c7, #0f172a)'
  },
  {
    id: 4,
    title: 'Yaen Ennai Pirindhaai',
    movie: 'Adithya Varma',
    singer: 'Sid Sriram',
    file: 'yaean ennai pirindhai.mp3',
    mood: 'Emotional',
    special: true,
    gradient: 'linear-gradient(135deg, #2563eb, #1e1b4b)'
  },
  {
    id: 5,
    title: 'Kadhaippoma',
    movie: 'Oh My Kadavule',
    singer: 'Sid Sriram, Ko Sesha',
    file: 'kadhaippomaa.mp3',
    mood: 'Romantic',
    special: true,
    gradient: 'linear-gradient(135deg, #06b6d4, #1d4ed8)'
  },
  {
    id: 6,
    title: 'Mudhal Nee Mudivum Nee',
    movie: 'Mudhal Nee Mudivum Nee',
    singer: 'Sid Sriram',
    file: 'mudhal nee mudivum nee.mp3',
    mood: 'Nostalgic',
    special: true,
    gradient: 'linear-gradient(135deg, #38bdf8, #0369a1)'
  },
  {
    id: 7,
    title: 'Yennai Maatrum Kadhale',
    movie: 'Naanum Rowdy Dhaan',
    singer: 'Sid Sriram',
    file: 'yenai maattrum kaadhale.mp3',
    mood: 'Romantic',
    special: false,
    gradient: 'linear-gradient(135deg, #60a5fa, #1e40af)'
  },
  {
    id: 8,
    title: 'Ennai Vittu',
    movie: 'Love Today',
    singer: 'Yuvan Shankar Raja',
    file: 'enai vitu.mp3',
    mood: 'Emotional',
    special: true,
    gradient: 'linear-gradient(135deg, #0ea5e9, #0f172a)'
  },
  {
    id: 9,
    title: 'Nee Nenacha',
    movie: 'Mr. Local',
    singer: 'Sid Sriram',
    file: 'nee nenacha.mp3',
    mood: 'Melody',
    special: false,
    gradient: 'linear-gradient(135deg, #22d3ee, #0284c7)'
  },
  {
    id: 10,
    title: 'Vaa Vaa Penne',
    movie: 'Uriyadi 2',
    singer: 'Sid Sriram, Priyanka NK',
    file: 'vaa vaa pennne.mp3',
    mood: 'Romantic',
    special: false,
    gradient: 'linear-gradient(135deg, #3b82f6, #172554)'
  },
  {
    id: 11,
    title: 'Anbae Peranbae',
    movie: 'NGK',
    singer: 'Sid Sriram, Shreya Ghoshal',
    file: 'anbae peranbae.mp3',
    mood: 'Romantic',
    special: true,
    gradient: 'linear-gradient(135deg, #0284c7, #312e81)'
  },
  {
    id: 12,
    title: 'Nee Singam Dhan',
    movie: 'Pathu Thala',
    singer: 'Sid Sriram',
    file: 'nee singam thaan.mp3',
    mood: 'Vibe',
    special: true,
    gradient: 'linear-gradient(135deg, #38bdf8, #1e293b)'
  },
  {
    id: 13,
    title: 'Tamilselvi',
    movie: 'Remo',
    singer: 'Nakash Aziz',
    file: 'tamilselvi.mp3',
    mood: 'Upbeat',
    special: false,
    gradient: 'linear-gradient(135deg, #0ea5e9, #0369a1)'
  },
  {
    id: 14,
    title: 'Yedi',
    movie: 'Nilavuku En Mel Ennadi Kobam',
    singer: 'G.V. Prakash Kumar, Dhanush, Jonita Gandhi',
    file: 'yedi.mp3',
    mood: 'Vibe',
    special: false,
    gradient: 'linear-gradient(135deg, #06b6d4, #1e3a8a)'
  },
  {
    id: 15,
    title: 'Arjunaru Villu',
    movie: 'Ghilli',
    singer: 'Sukhwinder Singh, Manikka Vinayagam',
    file: 'arjunar villu.mp3',
    mood: 'Mass',
    special: false,
    gradient: 'linear-gradient(135deg, #2563eb, #0f172a)'
  },
  {
    id: 16,
    title: 'Kelamal Kaiyile',
    movie: 'Azhagiya Tamil Magan',
    singer: 'Sriram Parthasarathy, Saindhavi',
    file: 'kaelaamal kaiyil.mp3',
    mood: 'Melody',
    special: false,
    gradient: 'linear-gradient(135deg, #38bdf8, #1d4ed8)'
  },
  {
    id: 17,
    title: 'Siragugal',
    movie: 'Sarvam',
    singer: 'Javed Ali, Madhushree',
    file: 'siragugal.mp3',
    mood: 'Romantic',
    special: true,
    gradient: 'linear-gradient(135deg, #0ea5e9, #312e81)'
  },
  {
    id: 18,
    title: 'Kadhal Aasai',
    movie: 'Anjaan',
    singer: 'Yuvan Shankar Raja, Sooraj Santhosh',
    file: 'kaadhal aasai.mp3',
    mood: 'Romantic',
    special: true,
    gradient: 'linear-gradient(135deg, #0284c7, #1e1b4b)'
  },
  {
    id: 19,
    title: 'Kannadi Poove',
    movie: 'Retro',
    singer: 'Kapil Kapilan',
    file: 'kannadi poove.mp3',
    mood: 'Soulful',
    special: true,
    gradient: 'linear-gradient(135deg, #22d3ee, #1e3a8a)'
  },
  {
    id: 20,
    title: 'Vazhithunaiye',
    movie: 'Dragon',
    singer: 'Sid Sriram, Sanjana Kalmanje',
    file: 'vazhithunaiye.mp3',
    mood: 'Romantic',
    special: true,
    gradient: 'linear-gradient(135deg, #3b82f6, #0f172a)'
  },
  {
    id: 21,
    title: 'Vilambara Idaiveli',
    movie: 'Imaikkaa Nodigal',
    singer: 'Christopher Stanley, Sudharshan Ashok',
    file: 'vilambara idaiveli.mp3',
    mood: 'Chill',
    special: false,
    gradient: 'linear-gradient(135deg, #0ea5e9, #172554)'
  },
  {
    id: 22,
    title: 'Po Urave',
    movie: 'Kaatrin Mozhi',
    singer: 'Sid Sriram',
    file: 'po urave.mp3',
    mood: 'Soulful',
    special: false,
    gradient: 'linear-gradient(135deg, #38bdf8, #1e40af)'
  },
  {
    id: 23,
    title: 'Po Nee Po',
    movie: '3',
    singer: 'Mohit Chauhan, Anirudh Ravichander',
    file: 'po nee po.mp3',
    mood: 'Emotional',
    special: true,
    gradient: 'linear-gradient(135deg, #0284c7, #0f172a)'
  },
  {
    id: 24,
    title: 'Idhuvum Kadandhu Pogum',
    movie: 'Netrikann',
    singer: 'Sid Sriram',
    file: 'idhuvum kadanthu pogum.mp3',
    mood: 'Peace',
    special: true,
    gradient: 'linear-gradient(135deg, #06b6d4, #0369a1)'
  },
  {
    id: 25,
    title: 'Oxygen',
    movie: 'Kavan',
    singer: 'Hiphop Tamizha, Sudharshan Ashok',
    file: 'oxygen.mp3',
    mood: 'Vibe',
    special: false,
    gradient: 'linear-gradient(135deg, #2563eb, #1e293b)'
  },
  {
    id: 26,
    title: 'Kadhalikathey',
    movie: 'Imaikkaa Nodigal',
    singer: 'Kaushik Krish, Hiphop Tamizha',
    file: 'kaadhalikkatheyy.mp3',
    mood: 'Upbeat',
    special: false,
    gradient: 'linear-gradient(135deg, #0ea5e9, #1e1b4b)'
  },
  {
    id: 27,
    title: 'Mother Song',
    movie: 'Valimai',
    singer: 'Sid Sriram',
    file: 'mother song.mp3',
    mood: 'Emotional',
    special: true,
    gradient: 'linear-gradient(135deg, #60a5fa, #0f172a)'
  },
  {
    id: 28,
    title: 'Kadhalan',
    movie: 'Independent Song',
    singer: 'Havoc Mathan, Havoc Naveen',
    file: 'kaadhalan.mp3',
    mood: 'Independent',
    special: false,
    gradient: 'linear-gradient(135deg, #38bdf8, #312e81)'
  },
  {
    id: 29,
    title: 'Agalaathey',
    movie: 'Nerkonda Paarvai',
    singer: 'Yuvan Shankar Raja, Prithivee',
    lyricQuery: 'Agalaathey Nerkonda',
    file: 'agalaatheeyy.mp3',
    mood: 'Soulful',
    special: false,
    gradient: 'linear-gradient(135deg, #0284c7, #172554)'
  },
  {
    id: 30,
    title: 'Yavvana',
    movie: 'Sathya',
    singer: 'Yazin Nizar, Kalyani Nair',
    file: 'yavvana.mp3',
    mood: 'Melody',
    special: false,
    gradient: 'linear-gradient(135deg, #22d3ee, #1d4ed8)'
  },
  {
    id: 31,
    title: 'Manniley Eeramundu',
    movie: 'Jai Bhim',
    singer: 'Vaikom Vijayalakshmi',
    file: 'manniley eramundu.mp3',
    mood: 'Peace',
    special: false,
    gradient: 'linear-gradient(135deg, #0ea5e9, #1e293b)'
  },
  {
    id: 32,
    title: 'Piriyadha Enna',
    movie: 'Pattas',
    singer: 'Vijay Yesudas, Niranjana',
    file: 'piriyaatha enna.mp3',
    mood: 'Melody',
    special: false,
    gradient: 'linear-gradient(135deg, #3b82f6, #1e3a8a)'
  },
  {
    id: 33,
    title: 'Idhayathai Oru Nodi',
    movie: 'Semma Botha Aagathey',
    singer: 'Yuvan Shankar Raja',
    file: 'idhaviyathai oru nodi.mp3',
    mood: 'Chill',
    special: false,
    gradient: 'linear-gradient(135deg, #06b6d4, #0f172a)'
  },
  {
    id: 34,
    title: 'Yaar Enna Sonnalum',
    movie: 'Aambala',
    singer: 'Kutle Khan, Anthony Daasan, Varun',
    file: 'yaar enna sonaalum.mp3',
    mood: 'Vibe',
    special: false,
    gradient: 'linear-gradient(135deg, #2563eb, #0369a1)'
  },
  {
    id: 35,
    title: 'Paniththuli',
    movie: 'Raangi',
    singer: 'Chinmayi, C. Sathya',
    file: 'panniththuli.mp3',
    mood: 'Melody',
    special: false,
    gradient: 'linear-gradient(135deg, #38bdf8, #1e1b4b)'
  },
  {
    id: 36,
    title: 'Love Me Again',
    movie: 'Independent Song',
    singer: 'Havoc Brothers',
    file: 'love me again.mp3',
    mood: 'Independent',
    special: false,
    gradient: 'linear-gradient(135deg, #0ea5e9, #312e81)'
  },
  {
    id: 37,
    title: 'Kurumugil',
    movie: 'Sita Ramam',
    singer: 'Sai Vignesh',
    file: 'kurumugil.mp3',
    mood: 'Romantic',
    special: true,
    gradient: 'linear-gradient(135deg, #0284c7, #1e40af)'
  },
  {
    id: 38,
    title: 'Dhandiya',
    movie: 'Kadhalar Dhinam',
    singer: 'Unni Menon, Sreekumar, Kavita Krishnamurthy',
    file: 'dhaandiya.mp3',
    mood: 'Classic',
    special: false,
    gradient: 'linear-gradient(135deg, #22d3ee, #0f172a)'
  },
  {
    id: 39,
    title: 'The Life of Ram',
    movie: '96',
    singer: 'Pradeep Kumar',
    file: 'the life of ram.mp3',
    mood: 'Peace',
    special: true,
    gradient: 'linear-gradient(135deg, #3b82f6, #172554)'
  },
  {
    id: 40,
    title: 'Poraney Poraney',
    movie: 'Vaagai Sooda Vaa',
    singer: 'Ranjith, Neha Bhasin',
    file: 'poraaneyy poraaneeyy.mp3',
    mood: 'Melody',
    special: false,
    gradient: 'linear-gradient(135deg, #0ea5e9, #0369a1)'
  },
  {
    id: 41,
    title: 'Ennavale Adi Ennavale',
    movie: 'Kadhalan',
    singer: 'P. Unnikrishnan',
    file: 'ennnavale adi ennavale.mp3',
    mood: 'Classic',
    special: true,
    gradient: 'linear-gradient(135deg, #38bdf8, #1e3a8a)'
  },
  {
    id: 42,
    title: 'Neethanadi',
    movie: 'Enna Solla Pogirai',
    singer: 'Mervin Solomon',
    file: 'neethaanadi.mp3',
    mood: 'Romantic',
    special: false,
    gradient: 'linear-gradient(135deg, #06b6d4, #1e1b4b)'
  },
  {
    id: 43,
    title: 'Vizhiye Kalangathey',
    movie: 'Vedigundu Pasangge',
    singer: 'Sathyaprakash, Shakthisree Gopalan',
    file: 'vizhiye kalangaathey.mp3',
    mood: 'Soulful',
    special: false,
    gradient: 'linear-gradient(135deg, #2563eb, #0f172a)'
  },
  {
    id: 44,
    title: 'Oorum Blood',
    movie: 'Dude',
    singer: 'Sai Abhyankkar, Deepthi Suresh, Bhumi, Paal Dabba',
    file: 'oorum blood.mp3',
    mood: 'Vibe',
    special: true,
    gradient: 'linear-gradient(135deg, #0ea5e9, #312e81)'
  },
  {
    id: 45,
    title: 'Anbe En Anbe',
    movie: 'Dhaam Dhoom',
    singer: 'Harish Raghavendra',
    file: 'anbe en anbe.mp3',
    mood: 'Classic',
    special: true,
    gradient: 'linear-gradient(135deg, #0284c7, #1e40af)'
  },
  {
    id: 46,
    title: 'Thuli Thuli',
    movie: 'Paiyaa',
    singer: 'Haricharan, Tanvi Shah',
    file: 'thuli thuli.mp3',
    mood: 'Nostalgic',
    special: true,
    gradient: 'linear-gradient(135deg, #22d3ee, #0369a1)'
  },
  {
    id: 47,
    title: 'En Kadhal Solla',
    movie: 'Paiyaa',
    singer: 'Yuvan Shankar Raja, Tanvi Shah',
    file: 'en kaadhal solla.mp3',
    mood: 'Romantic',
    special: true,
    gradient: 'linear-gradient(135deg, #3b82f6, #1e293b)'
  },
  {
    id: 48,
    title: 'Adada Mazhaida',
    movie: 'Paiyaa',
    singer: 'Rahul Nambiar, Saindhavi',
    file: 'adadaa mazhada.mp3',
    mood: 'Upbeat',
    special: true,
    gradient: 'linear-gradient(135deg, #38bdf8, #0f172a)'
  },
  {
    id: 49,
    title: 'Sathyama',
    movie: 'Independent Song',
    singer: 'Mugen Rao, Priyashankari',
    lyricQuery: 'Sathiyama',
    file: 'sathiyama.mp3',
    mood: 'Independent',
    special: false,
    gradient: 'linear-gradient(135deg, #0ea5e9, #172554)'
  },
  {
    id: 50,
    title: 'Kannadi Poovukku',
    movie: 'Enakku Vaaitha Adimaigal',
    singer: 'Haricharan, Jonita Gandhi',
    file: 'kannaadi poovuku.mp3',
    mood: 'Melody',
    special: false,
    gradient: 'linear-gradient(135deg, #06b6d4, #1e3a8a)'
  },
  {
    id: 51,
    title: 'Nallaru Po',
    movie: 'Dude',
    singer: 'Sai Abhyankkar, Tippu, Mohit Chauhan',
    file: 'nallaru po.mp3',
    mood: 'Vibe',
    special: false,
    gradient: 'linear-gradient(135deg, #2563eb, #1e1b4b)'
  },
  {
    id: 52,
    title: 'Magale',
    movie: 'Baththa',
    singer: 'Sai Abhyankkar, Harini',
    lyricQuery: 'Magale Baththa',
    file: 'magale.mp3',
    mood: 'Soulful',
    special: false,
    gradient: 'linear-gradient(135deg, #0284c7, #0f172a)'
  },
  {
    id: 53,
    title: 'Chella Magale',
    movie: 'Jana Nayagan',
    singer: 'Vijay',
    file: 'chellame magale.mp3',
    mood: 'Emotional',
    special: true,
    gradient: 'linear-gradient(135deg, #38bdf8, #1d4ed8)'
  },
  {
    id: 54,
    title: 'Dhinam Oru Kavidhai',
    movie: 'Independent Album',
    singer: 'Sriram Srinivasan',
    file: 'dhinam oru kavidhai.mp3',
    mood: 'Independent',
    special: false,
    gradient: 'linear-gradient(135deg, #22d3ee, #312e81)'
  },
  {
    id: 55,
    title: 'Azhage Azhage',
    movie: 'Independent Album',
    singer: 'Nishan K, Thenujah',
    lyricQuery: 'Azhage Nishan',
    file: 'azhage azhage.mp3',
    mood: 'Independent',
    special: false,
    gradient: 'linear-gradient(135deg, #0ea5e9, #1e40af)'
  }
];

window.SONGS_DATA = RAW_TRACKS.map((track) => ({
  ...track,
  src: MUSIC_BASE_URL + encodeURIComponent(track.file)
}));
