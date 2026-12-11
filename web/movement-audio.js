// The sole/grass layers retain the original footfall. Each metal gesture plays
// a separate close-miked plate recording; nothing in this mix runs on a loop.
let ctx, master, surfaceNoise, reflection, plates, loading;
const previousTake = [-1, -1];
const recording = new URL('./assets/armour-movement.wav', import.meta.url);

export function unlockSound() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = .7;
    master.connect(ctx.destination);

    surfaceNoise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = surfaceNoise.getChannelData(0);
    for (let i=0; i<data.length; i++) data[i] = Math.random()*2-1;
    const impulse = ctx.createBuffer(2, Math.ceil(ctx.sampleRate*.28), ctx.sampleRate);
    for (let channel=0; channel<2; channel++) {
      const samples = impulse.getChannelData(channel);
      for (let i=0; i<samples.length; i++) samples[i]=(Math.random()*2-1)*(1-i/samples.length)**4;
    }
    reflection=ctx.createConvolver(); reflection.buffer=impulse;
    const wet=ctx.createGain(); wet.gain.value=.09;
    reflection.connect(wet); wet.connect(master);
  }
  if (ctx.state!=='running') ctx.resume().catch(console.warn);
  if (!plates && !loading) {
    loading=fetch(recording).then(response=>{
      if (!response.ok) throw Error('Не удалось загрузить звук доспехов');
      return response.arrayBuffer();
    }).then(data=>ctx.decodeAudioData(data)).then(buffer=>{plates=buffer;})
      .catch(console.warn).finally(()=>{loading=null;});
  }
}

function surface(t, duration, type, frequency, volume, decay) {
  const src=ctx.createBufferSource(), filter=ctx.createBiquadFilter(), gain=ctx.createGain();
  src.buffer=surfaceNoise; src.playbackRate.value=.8+Math.random()*.4;
  filter.type=type; filter.frequency.value=frequency; filter.Q.value=.6;
  gain.gain.setValueAtTime(.0001,t);
  gain.gain.exponentialRampToValueAtTime(volume,t+.004);
  gain.gain.exponentialRampToValueAtTime(.0001,t+decay);
  src.connect(filter);filter.connect(gain);gain.connect(master);gain.connect(reflection);
  src.start(t,.5*Math.random());src.stop(t+duration);
}

function playPlate(t, group, level, pan) {
  if (!plates) return;
  const prev=previousTake[group];
  const take=prev<0?Math.floor(Math.random()*3):(prev+1+Math.floor(Math.random()*2))%3;
  previousTake[group]=take;
  const src=ctx.createBufferSource(), gain=ctx.createGain(), position=ctx.createStereoPanner();
  src.buffer=plates;
  src.playbackRate.value=(group===0?.87:.97)+Math.random()*.09;
  gain.gain.value=level*(.92+Math.random()*.14);
  position.pan.value=pan;
  src.connect(gain);gain.connect(position);position.connect(master);position.connect(reflection);
  // Six 400 ms slots. Each has its own natural attack, release and short silent tail.
  src.start(t,(group*3+take)*.4,.4);
}

export function footstep(intensity, pan) {
  if (ctx?.state!=='running') return;
  const t=ctx.currentTime+.004;
  surface(t,.30,'lowpass',120,.60*intensity,.20);
  surface(t,.20,'bandpass',900,.05*intensity,.10);
  playPlate(t+.012,0,.24*intensity,pan);
}

export function armourShift(intensity, pan) {
  if (ctx?.state==='running') playPlate(ctx.currentTime+.004,1,.102*intensity,pan);
}
