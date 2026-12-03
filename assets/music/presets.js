// 新预设可复制 soundscapes 的一项并使用新的稳定标识。混音 JSON 按该标识引用乐曲。
// seaNotes 和 leadNotes 的每对数字是两小节内的八分音符位置（0–15）和和弦音序号（0–4）。
// progression 使用 palette 内的和弦名。bars 是每个和弦持续的小节数，地貌可调整时值。
// ocean / land / lead 分别设置主音色、音量、第一和第二附加音色。沿用该声部界面提供的音色。
// source 可省略；如有参考作品，应保留名称和链接，并核对 docs/配乐来源.md。
(() => {
  // 每个和弦包含五个 MIDI 音高，60 代表中央 C。
  const palette={
    Dm7:[50,53,57,60,64],Gsus:[43,48,50,53,57],Am7:[45,48,52,55,59],
    F6:[41,45,48,50,55],Em7:[52,55,59,62,66],C6:[48,52,55,57,62],
    G6:[43,47,50,52,57],Dsus:[50,55,57,60,64]
  };
  const soundscapes={
    trench:{name:'海沟呼吸',description:'海洋的低弦缓慢变亮再合拢。岸线靠近时，陶鼓的两下轻叩把长音分出段落。',
      speed:.75,phrase:'original',progression:['Dm7','Am7','Gsus','Dm7'],bars:3,
      seaNotes:[[10,0]],leadNotes:[[0,0],[7,2],[14,1]],
      ocean:['swell',108,'off','halo'],land:['clay',90,'bass','harp'],lead:['halo',92,'bowed','flute']},
    droplets:{name:'叶尖晨露',description:'电琴每颗音先闪出金属光泽，再收成圆润的尾音。点亮国家把零散的敲击连成上行短句。',
      speed:1.15,phrase:'rise',progression:['C6','Em7','F6','G6'],bars:1,
      seaNotes:[[3,2],[11,1]],leadNotes:[[0,0],[2,1],[5,2],[9,1],[11,2],[14,3]],
      ocean:['felt',78,'dew','glassHarp'],land:['kalimba',85,'clay','harp'],lead:['dew',108,'harp','celesta']},
    mesa:{name:'赤土回声',description:'陶鼓起音短，敲下去的空腔声微微滑低。未点亮国家给出低处的节拍，点亮国家隔拍在高处敲回。',
      speed:1.25,phrase:'turn',progression:['Am7','Dsus','Em7','Am7'],bars:2,
      seaNotes:[[6,0],[13,2]],leadNotes:[[0,0],[3,2],[7,1],[10,3],[15,0]],
      ocean:['strings',74,'swell','off'],land:['clay',112,'bass','kalimba'],lead:['clay',100,'dew','flute']},
    lights:{name:'极光弦幕',description:'弓擦晶片的高泛音先浮现，基音随后托住它。海洋铺开长和声，点亮国家在上方拉出另一道缓慢的旋律。',
      speed:.9,phrase:'rise',progression:['F6','Am7','Em7','Gsus'],bars:2,
      seaNotes:[[4,2],[12,3]],leadNotes:[[0,1],[6,3],[10,2],[15,0]],
      ocean:['bowed',94,'swell','glassHarp'],land:['dew',80,'harp','viola'],lead:['bowed',96,'flute','halo']}
  };
  const instruments={
    strings:{shape:1,curve:1.4,attack:.005,release:.34,decay:.07,sustain:.28},
    wood:{shape:0,curve:.8,attack:.002,release:.17,decay:.032,sustain:.2},
    keys:{shape:0,curve:1.8,attack:.035,release:.57,decay:.17,sustain:.55},
    harp:{shape:1,curve:.85,attack:.003,release:.66,decay:.065,sustain:.32},
    bass:{shape:1,curve:1.7,attack:.007,release:.42,decay:.12,sustain:.34},
    kalimba:{shape:0,curve:1,attack:.002,release:.62,decay:.075,sustain:.36,partial:[3.17,.32,.095]},
    nylon:{shape:1,curve:1.15,attack:.009,release:.43,decay:.13,sustain:.44,partial:[2,.25,.17]}
  };
  window.planetMusicLibrary = {soundscapes, palette, instruments};
})();
