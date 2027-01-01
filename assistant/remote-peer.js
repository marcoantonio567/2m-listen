// A conexão WebRTC entre os dois computadores, igual dos dois lados do acesso remoto. Dois canais de texto: “control” (em ordem, nada se perde) e
// “move” (os movimentos do mouse: o que atrasa é jogado fora). Quem decide o que vale é o remote.js; aqui os recados só passam.
const act = (name, ...args) => window.assistant.do(name, ...args);

class Peer {
  constructor(ice) {
    const pc = this.pc = new RTCPeerConnection({ iceServers: ice, bundlePolicy: 'max-bundle' });
    this.control = this.move = null; this.early = []; this.was = '';
    pc.onicecandidate = ({ candidate: c }) => { if (c?.candidate) act('signal', { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex }); };
    pc.onconnectionstatechange = () => {
      const now = pc.connectionState;
      if (now === 'connected') { if (this.was === 'disconnected') act('back'); this.route(); }
      if (now === 'disconnected') act('lost');
      if (now === 'failed') act('failed');
      this.was = now;
    };
  }
  use(channel) {
    this[channel.label] = channel;
    channel.onmessage = ({ data }) => { if (typeof data === 'string') act('text', data); };
    if (channel.label !== 'control') return;
    channel.onopen = () => act('open');
    channel.onclose = () => setTimeout(() => act('failed'), 1500); // se o outro lado encerrou, o aviso dele chega antes pelo servidor
    if (channel.readyState === 'open') act('open');
  }
  async signal({ sdp, candidate }) {
    if (candidate) { if (this.early) this.early.push(candidate); else await this.pc.addIceCandidate(candidate).catch(() => {}); return; }
    await this.pc.setRemoteDescription(sdp);
    const early = this.early || []; this.early = null;
    for (const c of early) await this.pc.addIceCandidate(c).catch(() => {});
  }
  async describe(make) { await this.pc.setLocalDescription(await this.pc[make]()); act('signal', { sdp: this.pc.localDescription.sdp }); }
  send(text, channel = this.control) { if (channel?.readyState === 'open') channel.send(text); }
  // direto entre os dois ou repassado pelo TURN: vai para o registro
  async route() {
    const all = await this.pc.getStats(), by = (id) => all.get(id);
    for (const s of all.values()) if (s.type === 'transport' && s.selectedCandidatePairId) {
      const pair = by(s.selectedCandidatePairId);
      act('route', [pair?.localCandidateId, pair?.remoteCandidateId].some(id => by(id)?.candidateType === 'relay') ? 'repassada' : 'direta');
    }
  }
}
