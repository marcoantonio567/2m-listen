// A página escondida do computador controlado: recebe a ligação e, só quando o app manda (capture), captura a tela e a envia.
const FPS = 30, BITRATE = 8e6;
let peer = null, sender = null, track = null, motion = false;

// motion: a imagem acompanha o movimento (vídeos, rolagem) e perde nitidez; sem ele, as letras ficam nítidas e a imagem pula mais
async function look() {
  if (track) track.contentHint = motion ? 'motion' : 'detail';
  if (!sender) return;
  const p = sender.getParameters();
  p.degradationPreference = motion ? 'maintain-framerate' : 'maintain-resolution';
  for (const e of p.encodings || []) { e.maxBitrate = BITRATE; e.maxFramerate = FPS; }
  await sender.setParameters(p).catch(() => {});
}
// chamada pelo app (remote-windows.js) depois de a pessoa aceitar ou a senha conferir; de novo ao trocar de monitor
async function capture() {
  const was = track, stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: FPS }, cursor: 'always' }, audio: false });
  const mine = track = stream.getVideoTracks()[0];
  mine.onended = () => setTimeout(() => { if (track === mine) act('broken'); }, 3000); // o monitor sumiu: o app escolhe outro
  await sender.replaceTrack(mine);
  await look();
  if (was) { was.onended = null; was.stop(); }
}

window.assistant.onEvent(async (ev) => {
  try {
    if (ev.type === 'start') { peer = new Peer(ev.ice); peer.pc.ondatachannel = ({ channel }) => { if (['control', 'move'].includes(channel.label)) peer.use(channel); }; }
    else if (ev.type === 'signal') {
      await peer.signal(ev);
      if (!ev.sdp) return;
      const video = peer.pc.getTransceivers().find(t => t.receiver.track.kind === 'video');
      video.direction = 'sendonly'; sender = video.sender; // combinado já, sem imagem: ela só entra em capture()
      await peer.describe('createAnswer');
    } else if (ev.type === 'message') peer?.send(ev.text);
    else if (ev.type === 'look') { motion = ev.motion; await look(); }
  } catch (e) { console.error(e); act('failed'); }
});
act('ready');
