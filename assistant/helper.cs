// Auxiliar nativo do assistente. O app compila este arquivo com o csc.exe que já vem no Windows.
//   helper.exe desktop   captura a tela e envia mouse/teclado (um pedido JSON por linha); também serve ao acesso remoto
//   helper.exe mic       repassa o som do microfone (PCM 16 kHz mono) para o reconhecimento local
//   helper.exe speech    ouve o microfone e devolve o texto em pt-BR (reconhecimento online do Windows; só reserva)
// Fechar a entrada padrão encerra o processo (e, nos modos mic e speech, desliga o microfone).
// Atenção: o csc.exe do Windows só entende C# 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Automation.Text;
using Windows.Foundation;
using Windows.Globalization;
using Windows.Media.SpeechRecognition;
using Point = System.Drawing.Point;
using Dict = System.Collections.Generic.Dictionary<string, object>;

static class Program {
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
  static StreamWriter output;
  public static void Send(Dict d) { lock (output) { output.Write(Json.Serialize(d) + "\n"); output.Flush(); } }

  static int Main(string[] args) {
    output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
    var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    if (args.Length > 0 && args[0] == "mic") return Speech.Raw(input);
    if (args.Length > 0 && args[0] == "speech") return Speech.Run(input, args.Length > 1 ? args[1] : null);
    // coordenadas em pixels reais, mesmo com a escala do Windows em 125%/150%
    try { Native.SetProcessDpiAwarenessContext((IntPtr)(-4)); } catch { Native.SetProcessDPIAware(); }
    Native.timeBeginPeriod(1); // sem isto, cada Sleep curto dura 15 ms e a digitação fica quase 4 vezes mais lenta
    string line;
    while ((line = input.ReadLine()) != null) {
      if (line.Trim() == "") continue;
      object id = null;
      try {
        var m = Json.Deserialize<Dict>(line);
        m.TryGetValue("id", out id);
        var r = Remote.Handle(m) ?? Desktop.Handle(m);
        r["id"] = id; r["ok"] = true; Send(r);
      } catch (Exception e) { Send(new Dict { { "id", id }, { "ok", false }, { "error", e.Message } }); }
    }
    Remote.Free();
    return 0;
  }
}

// Acesso remoto: o mouse e o teclado de quem controla este computador de outro (remote-input.js). Diferente das ações da IA, o que é apertado fica
// apertado até o outro lado soltar. own: o processo do 2M Listen. Nas janelas dele, e com os atalhos dele, quem controla de longe não mexe:
// é ali que se aceita a conexão e se liga o acesso. Soltar vale sempre, para nada ficar preso.
static class Remote {
  static readonly HashSet<int> keys = new HashSet<int>();       // código de varredura, + 0x100 nas estendidas
  static readonly HashSet<int> buttons = new HashSet<int>();
  static readonly uint[] Down = { 0x0002, 0x0020, 0x0008, 0x0080, 0x0080 }, Up = { 0x0004, 0x0040, 0x0010, 0x0100, 0x0100 }; // esquerdo, meio, direito e os dois laterais

  static int I(Dict m, string k) { object v; return m.TryGetValue(k, out v) && v != null ? Convert.ToInt32(v) : 0; }
  static bool Own(IntPtr h, int own) { uint pid; Native.GetWindowThreadProcessId(h, out pid); return own != 0 && pid == own; }
  static Dict Refused() { return new Dict { { "own", true } }; }

  // null: a operação não é daqui
  public static Dict Handle(Dict m) {
    object op; m.TryGetValue("op", out op);
    if ((op as string) == "rfree") { Free(); return new Dict(); }
    if ((op as string) == "rkey") return Key(I(m, "scan"), I(m, "ext") != 0, I(m, "down") != 0, I(m, "own"));
    if ((op as string) != "rmouse") return null;
    object act; m.TryGetValue("act", out act);
    int x = I(m, "x"), y = I(m, "y"), b = I(m, "button"), own = I(m, "own");
    if ((act as string) == "move") { Native.Pointer(x, y, 0, 0); return new Dict(); }
    if (b < 0 || b > 4) throw new Exception("botão desconhecido");
    if ((act as string) == "up") { if (buttons.Remove(b)) Native.Pointer(x, y, Up[b], b > 2 ? b - 2 : 0); return new Dict(); }
    if (Own(Native.WindowFromPoint(new Point(x, y)), own)) return Refused();
    if ((act as string) == "down") { buttons.Add(b); Native.Pointer(x, y, Down[b], b > 2 ? b - 2 : 0); }
    if ((act as string) == "wheel") {
      if (I(m, "dy") != 0) Native.Pointer(x, y, 0x0800, -I(m, "dy"));
      if (I(m, "dx") != 0) Native.Pointer(x, y, 0x1000, I(m, "dx"));
    }
    return new Dict();
  }

  static Dict Key(int scan, bool ext, bool down, int own) {
    int k = scan + (ext ? 0x100 : 0);
    if (!down) { if (keys.Remove(k)) Native.Scan(scan, ext, true); return new Dict(); }
    if (Own(Native.GetForegroundWindow(), own)) return Refused();
    // Ctrl+Alt+L, O, P e D (index.js), com a letra apertada por último: é nela que o Windows dispara o atalho
    uint vk = ext ? 0 : Native.MapVirtualKey((uint)scan, 1);
    if ((vk == 0x4C || vk == 0x4F || vk == 0x50 || vk == 0x44) && Native.GetAsyncKeyState(0x11) < 0 && Native.GetAsyncKeyState(0x12) < 0) return Refused();
    keys.Add(k); Native.Scan(scan, ext, false);
    return new Dict();
  }

  // a conexão acabou, ou quem controla saiu da janela: nada fica apertado
  public static void Free() {
    foreach (int k in new List<int>(keys)) try { Native.Scan(k & 0xFF, k > 0xFF, true); } catch { }
    keys.Clear();
    Point p; Native.GetCursorPos(out p);
    foreach (int b in new List<int>(buttons)) try { Native.Pointer(p.X, p.Y, Up[b], b > 2 ? b - 2 : 0); } catch { }
    buttons.Clear();
  }
}

static class Speech {
  static SpeechRecognizer rec;
  static volatile bool closing;

  static void Fail(Exception e) {
    if (e is AggregateException) e = ((AggregateException)e).Flatten().InnerException;
    string code = "outro";
    if ((uint)e.HResult == 0x80045509) code = "privacidade";       // reconhecimento de fala online desligado
    else if (e is UnauthorizedAccessException) code = "microfone"; // acesso ao microfone negado
    Program.Send(new Dict { { "ev", "error" }, { "code", code }, { "message", e.Message } });
  }

  // espera uma operação do WinRT (o AsTask() não compila com o csc.exe do Windows)
  static void Done(IAsyncInfo op) {
    while (op.Status == AsyncStatus.Started) Thread.Sleep(10);
    if (op.Status == AsyncStatus.Error) throw op.ErrorCode;
    if (op.Status == AsyncStatus.Canceled) throw new OperationCanceledException();
  }

  static int failures;
  static int silence = 3600; // segundos; o padrão do Windows (5 s) desligava a escuta no meio do uso

  static void Emit(string ev, string key, object value) { Program.Send(new Dict { { "ev", ev }, { key, value } }); }

  static void Listen() {
    var r = rec = new SpeechRecognizer(new Language("pt-BR"));
    var limit = TimeSpan.FromSeconds(silence);
    r.Timeouts.InitialSilenceTimeout = limit;
    r.Timeouts.BabbleTimeout = TimeSpan.Zero;
    r.ContinuousRecognitionSession.AutoStopSilenceTimeout = limit;
    r.Constraints.Add(new SpeechRecognitionTopicConstraint(SpeechRecognitionScenario.Dictation, "ditado"));
    var op = r.CompileConstraintsAsync(); Done(op);
    var c = op.GetResults();
    if (c.Status != SpeechRecognitionResultStatus.Success) throw new Exception("O Windows não preparou o ditado: " + c.Status);
    r.StateChanged += (s, a) => Emit("state", "state", a.State.ToString());
    r.RecognitionQualityDegrading += (s, a) => Emit("problem", "problem", a.Problem.ToString());
    r.HypothesisGenerated += (s, a) => Emit("partial", "text", a.Hypothesis.Text);
    var session = r.ContinuousRecognitionSession;
    session.ResultGenerated += (s, a) => {
      failures = 0;
      bool rejected = a.Result.Confidence == SpeechRecognitionConfidence.Rejected || a.Result.Text.Trim() == "";
      if (rejected) Emit("rejected", "text", a.Result.Text);
      else Program.Send(new Dict { { "ev", "final" }, { "text", a.Result.Text }, { "confidence", a.Result.Confidence.ToString() } });
    };
    session.Completed += (s, a) => { if (!closing) Task.Run(() => Again(session, a.Status)); };
    Done(session.StartAsync());
    Emit("listening", "silence", silence);
  }

  // A escuta parou sem ninguém pedir: volta a ouvir. Só desiste depois de várias falhas seguidas.
  static void Again(SpeechContinuousRecognitionSession session, SpeechRecognitionResultStatus status) {
    bool normal = status == SpeechRecognitionResultStatus.TimeoutExceeded || status == SpeechRecognitionResultStatus.Success;
    Emit("restart", "status", status.ToString());
    try {
      if (normal) { Thread.Sleep(100); Done(session.StartAsync()); Emit("listening", "silence", silence); return; }
    } catch { }
    while (!closing) {
      if (++failures > 5) { Fail(new Exception("a escuta parou várias vezes seguidas (" + status + ").")); Environment.Exit(1); }
      Thread.Sleep(500 * failures);
      try { try { rec.Dispose(); } catch { } Listen(); return; }
      catch (Exception e) { if (failures >= 5) { Fail(e); Environment.Exit(1); } }
    }
  }

  // Lê o microfone padrão em PCM 16 kHz mono de 16 bits até fechar. Devolve o erro do Windows, ou -1 se o som parar de chegar.
  static int Capture(int ms, Action<byte[]> sink) {
    var f = new Native.WAVEFORMATEX { tag = 1, channels = 1, rate = 16000, bytesPerSec = 32000, align = 2, bits = 16 };
    IntPtr h;
    int err = Native.waveInOpen(out h, -1, ref f, IntPtr.Zero, IntPtr.Zero, 0);
    if (err != 0) return err;
    int bytes = 32 * ms, size = Marshal.SizeOf(typeof(Native.WAVEHDR));
    var heads = new IntPtr[8];
    for (int i = 0; i < heads.Length; i++) {
      heads[i] = Marshal.AllocHGlobal(size);
      Marshal.StructureToPtr(new Native.WAVEHDR { data = Marshal.AllocHGlobal(bytes), length = (uint)bytes }, heads[i], false);
      Native.waveInPrepareHeader(h, heads[i], size); Native.waveInAddBuffer(h, heads[i], size);
    }
    Native.waveInStart(h);
    var buf = new byte[bytes];
    for (int i = 0; !closing; i = (i + 1) % heads.Length) {
      Native.WAVEHDR w;
      int waited = 0;
      do {
        Thread.Sleep(10);
        if ((waited += 10) > 4000) return -1;
        w = (Native.WAVEHDR)Marshal.PtrToStructure(heads[i], typeof(Native.WAVEHDR));
      } while ((w.flags & 1) == 0 && !closing);
      if (closing) break;
      Marshal.Copy(w.data, buf, 0, bytes);
      Native.waveInAddBuffer(h, heads[i], size);
      sink(buf);
    }
    return 0;
  }

  // Nível do microfone (0 a 100), para o usuário ver se o som está chegando.
  static void Meter() {
    int last = -1, zeros = 0;
    Capture(150, buf => {
      double sum = 0; int peak = 0, n = buf.Length / 2;
      for (int i = 0; i < n; i++) { int x = BitConverter.ToInt16(buf, i * 2); sum += (double)x * x; peak = Math.Max(peak, Math.Abs(x)); }
      // -65 dB = 0, -20 dB = 100
      double db = 20 * Math.Log10(Math.Max(1, Math.Sqrt(sum / n)) / 32768);
      int v = (int)Math.Max(0, Math.Min(100, (db + 65) / 45 * 100));
      if (v != last) { last = v; Emit("level", "v", v); }
      zeros = peak == 0 ? zeros + 1 : 0;
      if (zeros == 27) Emit("problem", "problem", "Mute"); // 4 s de silêncio digital: mudo ou sem sinal
    });
  }

  // Modo mic: só repassa o som, para o reconhecimento local (speech-local.js).
  public static int Raw(StreamReader input) {
    var o = Console.OpenStandardOutput();
    Task.Run(() => { while (input.ReadLine() != null) { } closing = true; });
    int err;
    try { err = Capture(60, buf => { o.Write(buf, 0, buf.Length); o.Flush(); }); } catch (IOException) { return 0; } // quem ouvia saiu
    if (err != 0) Console.Error.Write("erro:" + err);
    return err == 0 ? 0 : 1;
  }

  public static int Run(StreamReader input, string limit) {
    if (limit != null) silence = int.Parse(limit); // usado nos testes
    try { Listen(); } catch (Exception e) { Fail(e); return 1; }
    Task.Run(() => { try { Meter(); } catch { } });
    while (input.ReadLine() != null) { }
    closing = true;
    return 0;
  }
}

static class Desktop {
  static Point? last;           // onde o assistente deixou o mouse: se mudou, o usuário está usando
  const int UserMovedPx = 12;

  static int I(Dict m, string k, int def = 0) { object v; return m.TryGetValue(k, out v) && v != null ? Convert.ToInt32(v) : def; }
  static long L(Dict m, string k) { object v; return m.TryGetValue(k, out v) && v != null ? Convert.ToInt64(v) : 0; }
  static string S(Dict m, string k) { object v; return m.TryGetValue(k, out v) && v != null ? v.ToString() : ""; }

  // O usuário mexeu no mouse desde a última ação? Isso não para nada: só faz o mouse voltar para onde ele estava.
  static bool UserMoved(Point p) {
    return last != null && (Math.Abs(p.X - last.Value.X) > UserMovedPx || Math.Abs(p.Y - last.Value.Y) > UserMovedPx);
  }
  static bool ButtonHeld() { return Native.GetAsyncKeyState(1) < 0 || Native.GetAsyncKeyState(2) < 0 || Native.GetAsyncKeyState(4) < 0; }
  // Ctrl, Alt, Shift ou Win apertados pelo usuário (acabou de usar um atalho): mudariam o clique ou a tecla da ação
  static bool ModifierHeld() { foreach (int vk in new[] { 0x10, 0x11, 0x12, 0x5B, 0x5C }) if (Native.GetAsyncKeyState(vk) < 0) return true; return false; }
  static Dict Flag(string k) { return new Dict { { k, true } }; }
  static void Place(int x, int y, bool hold = false) {
    if (hold) Native.Hold(x, y);
    Native.SetCursorPos(x, y);
    Point p; Native.GetCursorPos(out p); last = p;
    Thread.Sleep(40);
  }

  public static Dict Handle(Dict m) {
    string op = S(m, "op");
    long avoid = L(m, "avoid"); // a janela do próprio assistente: ele nunca pode clicar ou digitar nela
    int x = I(m, "x"), y = I(m, "y");
    switch (op) {
      case "shot": return Shot(I(m, "screen"), I(m, "maxW", 1366));
      case "probe": return Probe(() => AutomationElement.FromPoint(new System.Windows.Point(x, y)), Root(Native.WindowFromPoint(new Point(x, y))), S(m, "name"), S(m, "type"));
      case "probeFocus": return Probe(() => AutomationElement.FocusedElement, Native.GetForegroundWindow(), "", "", I(m, "value") != 0);
      case "windows": return Windows(avoid);
      case "tabs": return Tabs(I(m, "limit", 600));
      case "list": return List(avoid, I(m, "limit", 1200));
      case "find": return Find(avoid, S(m, "text"), I(m, "limit", 600));
      case "front": return About(Front(avoid));
      case "detail": return Detail(System.Windows.Forms.Screen.FromPoint(new Point(x, y)).Bounds);
      case "still": return Still(avoid, I(m, "reset") != 0);
      case "activate": return new Dict { { "active", Activate((IntPtr)L(m, "hwnd")) } };
      case "move": case "click": case "scroll": case "drag":
        if (ButtonHeld() || ModifierHeld()) return Flag("busy");
        if ((long)Root(Native.WindowFromPoint(new Point(x, y))) == avoid) return Flag("overlay");
        if (op == "drag" && (long)Root(Native.WindowFromPoint(new Point(I(m, "x2"), I(m, "y2")))) == avoid) return Flag("overlay");
        Point user; Native.GetCursorPos(out user);
        bool giveBack = op != "move" && UserMoved(user);
        // Durante a ação (décimos de segundo) o mouse fica preso no ponto: um movimento do usuário não desvia o clique.
        try {
          Place(x, y, op != "move");
          if (op == "click") Click(x, y, S(m, "button"), Math.Max(1, Math.Min(3, I(m, "count", 1))));
          if (op == "scroll") {
            if (I(m, "dy") != 0) Native.MouseAt(x, y, 0x0800, -120 * I(m, "dy"));
            if (I(m, "dx") != 0) Native.MouseAt(x, y, 0x1000, 120 * I(m, "dx"));
          }
          if (op == "drag") {
            int x2 = I(m, "x2"), y2 = I(m, "y2");
            Native.MouseAt(x, y, 0x0002, 0);
            try { for (int i = 1; i <= 15; i++) { Place(x + (x2 - x) * i / 15, y + (y2 - y) * i / 15, true); } }
            finally { Native.MouseAt(x2, y2, 0x0004, 0); }
          }
          if (giveBack) Thread.Sleep(40);
        } finally { Native.Release(); }
        if (giveBack) Place(user.X, user.Y);
        return new Dict();
      case "held": return new Dict { { "down", Native.GetAsyncKeyState(I(m, "vk")) < 0 } };
      case "text": case "keys":
        if (ModifierHeld()) return Flag("busy");
        long fg = (long)Native.GetForegroundWindow();
        if (fg == avoid) return Flag("overlay");
        if (L(m, "hwnd") != 0 && fg != L(m, "hwnd")) return Flag("changed");
        if (op == "text") return Type(S(m, "text"), L(m, "hwnd"), avoid);
        Keys(S(m, "keys"), avoid != 0);
        return new Dict();
    }
    throw new Exception("operação desconhecida: " + op);
  }

  // Digita em lotes: um SendInput por até TypeBatch caracteres, em vez de um por caractere com pausa (4,5 ms por caractere medidos antes).
  // Antes de cada lote confere de novo o foco e as teclas do usuário; se algo mudou, para e diz quantos já foram ("typed"), para ninguém digitar de novo.
  // Enter e Tab vão sozinhos e esperam um pouco: podem fazer o programa agir (enviar, pular de campo, aceitar uma sugestão).
  const int TypeBatch = 16;
  static Dict Type(string text, long hwnd, long avoid) {
    int i = 0;
    while (i < text.Length) {
      if (i > 0) {
        string why = ModifierHeld() ? "busy" : (long)Native.GetForegroundWindow() == avoid ? "overlay" : hwnd != 0 && (long)Native.GetForegroundWindow() != hwnd ? "changed" : null;
        if (why != null) { var r = Flag(why); r["typed"] = i; return r; }
      }
      int n = 0;
      if (text[i] == '\n' || text[i] == '\t' || text[i] == '\r') { Native.Char(text[i]); n = 1; } // \r: nada, como antes
      else {
        while (n < TypeBatch && i + n < text.Length && text[i + n] != '\n' && text[i + n] != '\t' && text[i + n] != '\r') n++;
        if (n == TypeBatch && char.IsHighSurrogate(text[i + n - 1])) n--; // o par de um emoji vai junto
        if (n == 0) n = 1;
        Native.Chars(text, i, n);
      }
      i += n;
      Thread.Sleep(text[i - 1] == '\n' || text[i - 1] == '\t' ? 15 : 1);
    }
    return new Dict { { "typed", i } };
  }

  static void Click(int x, int y, string button, int count) {
    uint down = 0x0002, up = 0x0004;
    if (button == "direito") { down = 0x0008; up = 0x0010; }
    if (button == "meio") { down = 0x0020; up = 0x0040; }
    for (int i = 0; i < count; i++) { Native.MouseAt(x, y, down, 0); Thread.Sleep(30); Native.MouseAt(x, y, up, 0); Thread.Sleep(50); }
  }

  static readonly Dictionary<string, ushort> Vk = new Dictionary<string, ushort> {
    {"ctrl",0x11},{"alt",0x12},{"shift",0x10},{"win",0x5B},{"enter",0x0D},{"tab",0x09},{"esc",0x1B},{"space",0x20},
    {"backspace",0x08},{"delete",0x2E},{"insert",0x2D},{"home",0x24},{"end",0x23},{"pageup",0x21},{"pagedown",0x22},
    {"up",0x26},{"down",0x28},{"left",0x25},{"right",0x27},{"printscreen",0x2C},{"apps",0x5D},
    {"volumemute",0xAD},{"volumedown",0xAE},{"volumeup",0xAF},{"nexttrack",0xB0},{"prevtrack",0xB1},{"playpause",0xB3}
  };
  // own: recusa os atalhos do próprio assistente (Ctrl+Alt+L, O, P e D). Um deles permite o que está na tela: só o usuário pode apertá-lo.
  // Confere pelos códigos, e não pelo texto: “ctrl+ctrl+alt+o” ou uma letra acentuada da mesma tecla dão no mesmo.
  static void Keys(string combo, bool own) {
    var codes = new List<ushort>();
    foreach (var raw in combo.Split('+')) {
      string k = raw.Trim().ToLowerInvariant(); ushort v; int f;
      if (Vk.TryGetValue(k, out v)) codes.Add(v);
      else if (k.Length > 1 && k[0] == 'f' && int.TryParse(k.Substring(1), out f) && f >= 1 && f <= 24) codes.Add((ushort)(0x6F + f));
      else if (k.Length == 1) {
        short s = Native.VkKeyScan(k[0]);
        if (s == -1) throw new Exception("Tecla desconhecida: " + k);
        codes.Add((ushort)(s & 0xff));
      } else throw new Exception("Tecla desconhecida: " + k);
    }
    if (own && codes.Contains(0x11) && codes.Contains(0x12) && (codes.Contains(0x4C) || codes.Contains(0x4F) || codes.Contains(0x50) || codes.Contains(0x44))) throw new Exception("Este atalho é do próprio assistente e só o usuário o usa.");
    int n = 0;
    try { foreach (var c in codes) { Native.Key(c, false); n++; Thread.Sleep(15); } }
    finally { for (int i = n - 1; i >= 0; i--) Native.Key(codes[i], true); }
  }

  static Dict Shot(int index, int maxW) {
    var all = System.Windows.Forms.Screen.AllScreens;
    if (index < 0 || index >= all.Length) throw new Exception("Monitor inexistente. Há " + all.Length + ".");
    var b = all[index].Bounds;
    int w = Math.Min(maxW, b.Width), h = (int)Math.Round((double)b.Height * w / b.Width);
    using (var full = new Bitmap(b.Width, b.Height, PixelFormat.Format24bppRgb))
    using (var small = new Bitmap(w, h, PixelFormat.Format24bppRgb)) {
      using (var g = Graphics.FromImage(full)) g.CopyFromScreen(b.Location, Point.Empty, b.Size);
      using (var g = Graphics.FromImage(small)) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.DrawImage(full, 0, 0, w, h); }
      using (var ms = new MemoryStream()) {
        var p = new EncoderParameters(1); p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 80L);
        foreach (var codec in ImageCodecInfo.GetImageEncoders()) if (codec.MimeType == "image/jpeg") small.Save(ms, codec, p);
        Point cur; Native.GetCursorPos(out cur);
        IntPtr fg = Native.GetForegroundWindow();
        return new Dict { { "jpg", Convert.ToBase64String(ms.ToArray()) }, { "w", w }, { "h", h }, { "x", b.X }, { "y", b.Y },
          { "sw", b.Width }, { "sh", b.Height }, { "screens", all.Length }, { "title", Title(fg) }, { "process", Proc(fg) },
          { "cx", cur.X }, { "cy", cur.Y } };
      }
    }
  }

  static IntPtr Root(IntPtr h) { return Native.GetAncestor(h, 2); }
  static string Title(IntPtr h) { var sb = new StringBuilder(400); Native.GetWindowText(h, sb, 400); return sb.ToString(); }
  static string Proc(IntPtr h) {
    uint pid; Native.GetWindowThreadProcessId(h, out pid);
    try { return Process.GetProcessById((int)pid).ProcessName; } catch { return ""; }
  }

  static Dict About(IntPtr h) { return new Dict { { "hwnd", (long)h }, { "title", Title(h) }, { "process", Proc(h) } }; }

  static bool Shown(IntPtr h) {
    int cloaked; Native.DwmGetWindowAttribute(h, 14, out cloaked, 4);
    return Native.IsWindowVisible(h) && !Native.IsIconic(h) && cloaked == 0;
  }
  static uint Pid(IntPtr h) { uint pid; Native.GetWindowThreadProcessId(h, out pid); return pid; }

  // A janela em uso. Se o foco está no próprio assistente (o usuário digitou no painel), vale a que está logo atrás dele.
  static IntPtr Front(long avoid) {
    IntPtr fg = Native.GetForegroundWindow();
    uint mine = avoid == 0 ? 0 : Pid((IntPtr)avoid);
    if (fg != IntPtr.Zero && (mine == 0 || Pid(fg) != mine)) return fg;
    IntPtr found = IntPtr.Zero;
    Native.EnumWindows((h, l) => {
      if (!Shown(h) || Title(h) == "" || Pid(h) == mine) return true;
      found = h; return false;
    }, IntPtr.Zero);
    return found;
  }

  // ---- controles da janela em uso, lidos pela acessibilidade do Windows (sem imagem)
  const int MaxControls = 120, MaxTexts = 40;
  static readonly ControlType[] Kinds = {
    ControlType.Button, ControlType.Hyperlink, ControlType.MenuItem, ControlType.SplitButton, ControlType.ListItem, ControlType.TabItem,
    ControlType.CheckBox, ControlType.RadioButton, ControlType.Edit, ControlType.ComboBox, ControlType.Document, ControlType.TreeItem, ControlType.Text };
  static readonly AutomationProperty[] Wanted = {
    AutomationElement.NameProperty, AutomationElement.ControlTypeProperty, AutomationElement.BoundingRectangleProperty, AutomationElement.IsPasswordProperty,
    AutomationElement.HasKeyboardFocusProperty, AutomationElement.IsEnabledProperty, ValuePattern.ValueProperty, TogglePattern.ToggleStateProperty,
    SelectionItemPattern.IsSelectedProperty,
    // o que o leitor de tela também diz: a dica, o identificador interno (pista do rótulo de um controle sem nome), “obrigatório”,
    // “expandido/recolhido” e a situação de um item (“3 não lidas”). Quem monta o texto é o a11y.js
    AutomationElement.HelpTextProperty, AutomationElement.AutomationIdProperty, AutomationElement.IsRequiredForFormProperty,
    AutomationElement.ItemStatusProperty, ExpandCollapsePattern.ExpandCollapseStateProperty };

  static string Kind(ControlType t) { return t.ProgrammaticName.Replace("ControlType.", ""); }
  // uma linha só: um nome com quebras não pode se passar por outro item da lista
  static string Clean(string s, int max) {
    s = System.Text.RegularExpressions.Regex.Replace(s ?? "", @"[\s\p{C}]+", " ").Trim();
    return s.Length > max ? s.Substring(0, max) : s;
  }

  static Dict List(long avoid, int limit) {
    IntPtr fg = Front(avoid);
    var r = About(fg);
    r["els"] = new List<Dict>(); r["texts"] = new List<string>(); r["textAt"] = new List<int[]>(); r["more"] = 0; r["complete"] = false;
    if (fg == IntPtr.Zero) return r;
    var texts = new List<string>(); var at = new Dictionary<string, int[]>();
    var t = Task.Run(() => Controls(fg, texts, at));
    try { if (t.Wait(limit)) { r["texts"] = texts; r["textAt"] = texts.ConvertAll(s => at[s]); r["more"] = Math.Max(0, t.Result.Count - MaxControls); r["els"] = t.Result.GetRange(0, Math.Min(MaxControls, t.Result.Count)); r["complete"] = true; } } catch { }
    return r;
  }

  // texts recebe os avisos e rótulos visíveis que não são o nome de um controle (“Dados recebidos”, “Campo obrigatório”);
  // at, onde cada um está: x e y do centro, largura e altura, ou null se o mesmo texto aparece mais de uma vez
  static List<Dict> Controls(IntPtr fg, List<string> texts, Dictionary<string, int[]> at) {
    var said = new List<string>(); var names = new HashSet<string>();
    // menus e listas suspensas são janelas à parte do mesmo programa, por cima da principal
    var roots = new List<IntPtr>(); uint pid = Pid(fg);
    Native.EnumWindows((h, l) => { if (h == fg) return false; if (Pid(h) == pid && Shown(h)) roots.Add(h); return true; }, IntPtr.Zero);
    roots.Add(fg);
    var kinds = new Condition[Kinds.Length];
    for (int i = 0; i < kinds.Length; i++) kinds[i] = new PropertyCondition(AutomationElement.ControlTypeProperty, Kinds[i]);
    var cond = new AndCondition(new OrCondition(kinds), new PropertyCondition(AutomationElement.IsOffscreenProperty, false));
    var cache = new CacheRequest { AutomationElementMode = AutomationElementMode.None };
    foreach (var p in Wanted) cache.Add(p);
    var list = new List<Dict>();
    foreach (var root in roots) {
      AutomationElementCollection all;
      try { var el = AutomationElement.FromHandle(root); using (cache.Activate()) all = el.FindAll(TreeScope.Descendants, cond); }
      catch { if (root == fg) throw; continue; }
      Native.RECT w; Native.GetWindowRect(root, out w);
      foreach (AutomationElement e in all) {
        var c = e.Cached; var b = c.BoundingRectangle;
        if (b.IsEmpty || b.Width < 1 || b.Height < 1) continue;
        int x = (int)(b.X + b.Width / 2), y = (int)(b.Y + b.Height / 2);
        if (x < w.left || x >= w.right || y < w.top || y >= w.bottom) continue;
        if (c.ControlType == ControlType.Text) { 
          var s = Clean(c.Name, 100);
          if (at.ContainsKey(s)) at[s] = null;
          else if (s.Length > 1 && said.Count < 200) { said.Add(s); at[s] = new[] { x, y, (int)b.Width, (int)b.Height }; }
          continue;
        }
        names.Add(Clean(c.Name, 100));
        var d = new Dict { { "hwnd", (long)root }, { "name", Clean(c.Name, 100) }, { "type", Kind(c.ControlType) }, { "x", x }, { "y", y },
          { "w", (int)b.Width }, { "h", (int)b.Height } };
        if (!c.IsEnabled) d["off"] = true;
        if (c.HasKeyboardFocus) d["focus"] = true;
        if (c.IsPassword) d["password"] = true;
        else { var v = e.GetCachedPropertyValue(ValuePattern.ValueProperty, true) as string; if (v != null) d["value"] = Clean(v, 80); }
        object t = e.GetCachedPropertyValue(TogglePattern.ToggleStateProperty, true);
        if (t is ToggleState) d["state"] = (ToggleState)t == ToggleState.On ? "marcado" : (ToggleState)t == ToggleState.Off ? "desmarcado" : "parcial";
        else { object sel = e.GetCachedPropertyValue(SelectionItemPattern.IsSelectedProperty, true); if (sel is bool && (bool)sel) d["state"] = "selecionado"; }
        object ec = e.GetCachedPropertyValue(ExpandCollapsePattern.ExpandCollapseStateProperty, true);
        if (ec is ExpandCollapseState && (ExpandCollapseState)ec != ExpandCollapseState.LeafNode)
          d["expand"] = (ExpandCollapseState)ec == ExpandCollapseState.Collapsed ? "recolhido" : "expandido";
        object req = e.GetCachedPropertyValue(AutomationElement.IsRequiredForFormProperty, true);
        if (req is bool && (bool)req) d["required"] = true;
        var help = Clean(e.GetCachedPropertyValue(AutomationElement.HelpTextProperty, true) as string, 100);
        if (help != "") d["help"] = help;
        var aid = Clean(e.GetCachedPropertyValue(AutomationElement.AutomationIdProperty, true) as string, 60);
        if (aid != "") d["aid"] = aid;
        var status = Clean(e.GetCachedPropertyValue(AutomationElement.ItemStatusProperty, true) as string, 60);
        if (status != "") d["status"] = status;
        list.Add(d);
      }
    }
    foreach (var s in said) if (texts.Count < MaxTexts && !names.Contains(s)) texts.Add(s);
    return list;
  }

  // Um trecho dentro de um texto da janela em uso (uma palavra num documento ou numa página), que a lista de controles não separa.
  // rects: um retângulo por pedaço de linha; count: quantas vezes ele está à vista. Com mais de uma, quem pediu não sabe qual é.
  static Dict Find(long avoid, string text, int limit) {
    IntPtr fg = Front(avoid);
    var r = About(fg);
    r["count"] = 0; r["rects"] = new List<int[]>();
    if (fg == IntPtr.Zero || text.Trim() == "") return r;
    var t = Task.Run(() => Passages(fg, Clean(text, 300)));
    try { if (t.Wait(limit) && t.Result.Count > 0) { r["count"] = t.Result.Count; r["rects"] = t.Result[0]; } } catch { }
    return r;
  }
  static List<List<int[]>> Passages(IntPtr fg, string text) {
    var found = new List<List<int[]>>();
    Native.RECT w; Native.GetWindowRect(fg, out w);
    var window = new System.Windows.Rect(w.left, w.top, Math.Max(0, w.right - w.left), Math.Max(0, w.bottom - w.top));
    var root = AutomationElement.FromHandle(fg);
    // primeiro os documentos e campos, que têm o texto todo; só sem eles, os rótulos, que podem ser centenas
    foreach (var kinds in new[] { new[] { ControlType.Document, ControlType.Edit }, new[] { ControlType.Text, ControlType.Text } }) {
      var cond = new AndCondition(new OrCondition(new PropertyCondition(AutomationElement.ControlTypeProperty, kinds[0]), new PropertyCondition(AutomationElement.ControlTypeProperty, kinds[1])),
        new PropertyCondition(AutomationElement.IsOffscreenProperty, false), new PropertyCondition(AutomationElement.IsTextPatternAvailableProperty, true), new PropertyCondition(AutomationElement.IsPasswordProperty, false));
      foreach (AutomationElement e in root.FindAll(TreeScope.Descendants, cond)) {
        try {
          if (kinds[0] == ControlType.Text && (e.Current.Name ?? "").IndexOf(text, StringComparison.CurrentCultureIgnoreCase) < 0) continue;
          var clip = e.Current.BoundingRectangle; clip.Intersect(window);
          if (clip.IsEmpty) continue;
          var tp = (TextPattern)e.GetCurrentPattern(TextPattern.Pattern);
          string made = e.Current.FrameworkId; // Win32: também quando não diz
          if (!(string.IsNullOrEmpty(made) || made == "Win32" || made == "WinForm" ? Still(tp, text, clip, found) : Paragraphs(tp, text, clip, found))) return found;
        } catch { } // o elemento sumiu ou não responde: segue com os outros
      }
      if (found.Count > 0) break;
    }
    return found;
  }
  // Nos campos comuns do Windows, mover as pontas de um trecho (Move, MoveEndpoint…, Expand…) dá o foco ao campo e tira o usuário de onde ele está:
  // aqui só se lê, procura e mede (npm run telas confere). false: já não dá para saber qual é.
  static bool Still(TextPattern tp, string text, System.Windows.Rect clip, List<List<int[]>> found) {
    var seen = new TextPatternRange[0];
    try { seen = tp.GetVisibleRanges(); } catch { } // o programa não sabe dizer: vale o documento todo
    if (seen.Length == 0) seen = new[] { tp.DocumentRange };
    foreach (var part in seen) {
      string raw = part.GetText(200000), said = Flat(raw);
      int at = Next(said, text, 0);
      if (at < 0) continue;
      if (Next(said, text, at + 1) >= 0) return Lost(found);
      // “Ana” também está dentro de “semana”: procura junto o que vem depois (ou antes) dela, até só haver um lugar, e depois ela ali dentro
      TextPatternRange hit = null;
      for (int more = 0; more <= 40 && hit == null; more++) foreach (bool after in new[] { true, false }) {
        int from = after ? at : at - more, len = text.Length + more;
        if (from < 0 || from + len > raw.Length) continue;
        string around = raw.Substring(from, len);
        if (around.IndexOfAny(new[] { '\r', '\n', '\v' }) >= 0 || said.IndexOf(Flat(around), StringComparison.OrdinalIgnoreCase) != from || said.IndexOf(Flat(around), from + 1, StringComparison.OrdinalIgnoreCase) >= 0) continue;
        var place = part.FindText(around, false, true);
        hit = place == null || more == 0 ? place : place.FindText(text, !after, true);
        if (hit != null) break;
      }
      if (hit == null || !Flat(hit.GetText(-1)).Equals(text, StringComparison.OrdinalIgnoreCase)) return Lost(found);
      if (!Add(found, hit, clip)) return false;
    }
    return true;
  }
  static bool Lost(List<List<int[]>> found) { found.Clear(); found.Add(new List<int[]>()); found.Add(new List<int[]>()); return false; }
  // onde o texto aparece com as palavras inteiras (“Ana” não é um pedaço de “semana”), a partir de from; -1 se em lugar nenhum
  static int Next(string said, string text, int from) {
    for (int i = from; (i = i < said.Length ? said.IndexOf(text, i, StringComparison.OrdinalIgnoreCase) : -1) >= 0; i++) {
      int end = i + text.Length;
      if (i > 0 && char.IsLetterOrDigit(said[i - 1]) && char.IsLetterOrDigit(text[0])) continue;
      if (end < said.Length && char.IsLetterOrDigit(said[end]) && char.IsLetterOrDigit(text[text.Length - 1])) continue;
      return i;
    }
    return -1;
  }
  // guarda onde o trecho está, se à vista; false se já há mais de um
  static bool Add(List<List<int[]>> found, TextPatternRange hit, System.Windows.Rect clip) {
    var at = new List<int[]>();
    foreach (var b in hit.GetBoundingRectangles())
      if (!b.IsEmpty && b.Width >= 2 && b.Height >= 2 && clip.Contains(new System.Windows.Point(b.X + b.Width / 2, b.Y + b.Height / 2)))
        at.Add(new[] { (int)(b.X + b.Width / 2), (int)(b.Y + b.Height / 2), (int)b.Width, (int)b.Height });
    // o mesmo trecho visto por um elemento dentro do outro conta uma vez
    if (at.Count > 0 && !found.Exists(f => Math.Abs(f[0][0] - at[0][0]) < 4 && Math.Abs(f[0][1] - at[0][1]) < 4)) found.Add(at);
    return found.Count < 2;
  }
  // Navegadores e afins: parágrafo por parágrafo, só o que está à vista. O FindText dos navegadores, no documento inteiro, devolve o lugar deslocado (procura “Total” e
  // traz “tal: ”): aqui a posição vem do texto do parágrafo, e o que foi achado é conferido. false: já não dá para saber qual é.
  static bool Paragraphs(TextPattern tp, string text, System.Windows.Rect clip, List<List<int[]>> found) {
    var all = tp.DocumentRange;
    try {
      var seen = tp.GetVisibleRanges();
      if (seen.Length > 0) { all = seen[0].Clone(); all.MoveEndpointByRange(TextPatternRangeEndpoint.End, seen[seen.Length - 1], TextPatternRangeEndpoint.End); }
    } catch { } // o programa não sabe dizer: vale o documento todo
    var p = all.Clone();
    p.MoveEndpointByRange(TextPatternRangeEndpoint.End, p, TextPatternRangeEndpoint.Start);
    p.ExpandToEnclosingUnit(TextUnit.Paragraph);
    for (int n = 0; n < 1000; n++) {
      var said = Flat(p.GetText(-1));
      for (int i = Next(said, text, 0); i >= 0; i = Next(said, text, i + 1)) {
        var hit = p.Clone();
        hit.MoveEndpointByUnit(TextPatternRangeEndpoint.Start, TextUnit.Character, i);
        hit.MoveEndpointByRange(TextPatternRangeEndpoint.End, hit, TextPatternRangeEndpoint.Start);
        hit.MoveEndpointByUnit(TextPatternRangeEndpoint.End, TextUnit.Character, text.Length);
        if (!Flat(hit.GetText(-1)).Equals(text, StringComparison.OrdinalIgnoreCase)) {
          hit = p.FindText(text, false, true); // dentro de um parágrafo ele costuma acertar; só vale se for o único
          if (hit == null || said.IndexOf(text, i + 1, StringComparison.OrdinalIgnoreCase) >= 0 || !Flat(hit.GetText(-1)).Equals(text, StringComparison.OrdinalIgnoreCase)) return Lost(found);
        }
        if (!Add(found, hit, clip)) return false;
      }
      // no fim, há programa que diz que andou sem sair do lugar
      var before = p.Clone();
      if (p.Move(TextUnit.Paragraph, 1) == 0 || p.CompareEndpoints(TextPatternRangeEndpoint.Start, before, TextPatternRangeEndpoint.Start) <= 0) break;
      if (p.CompareEndpoints(TextPatternRangeEndpoint.Start, all, TextPatternRangeEndpoint.End) >= 0) break;
    }
    return true;
  }
  // quebras de linha e espaços especiais contam como espaço, um por um: a posição no texto não muda
  static string Flat(string s) { return System.Text.RegularExpressions.Regex.Replace(s ?? "", @"\s", " "); }

  // ---- a tela ainda está mudando? Compara miniaturas do monitor em uso; cursor de texto piscando não conta.
  const int GridW = 320, GridH = 180, GridTolerance = 12;
  static byte[] gridBase, gridLast;
  static byte[] Grid(IntPtr h) { return Grid(System.Windows.Forms.Screen.FromHandle(h).Bounds); }
  static byte[] Grid(Rectangle b) {
    using (var bmp = new Bitmap(GridW, GridH, PixelFormat.Format32bppRgb)) {
      using (var g = Graphics.FromImage(bmp)) {
        IntPtr dst = g.GetHdc(), src = Native.GetDC(IntPtr.Zero);
        try { Native.SetStretchBltMode(dst, 3); Native.StretchBlt(dst, 0, 0, GridW, GridH, src, b.X, b.Y, b.Width, b.Height, 0x00CC0020); }
        finally { Native.ReleaseDC(IntPtr.Zero, src); g.ReleaseHdc(dst); }
      }
      var data = bmp.LockBits(new Rectangle(0, 0, GridW, GridH), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
      var px = new byte[GridW * GridH * 4];
      try { Marshal.Copy(data.Scan0, px, 0, px.Length); } finally { bmp.UnlockBits(data); }
      return px;
    }
  }
  static bool Differs(byte[] a, byte[] b) {
    if (a == null || b == null) return false;
    int n = 0;
    for (int i = 0; i < a.Length; i += 4)
      if (Math.Abs(a[i] - b[i]) + Math.Abs(a[i + 1] - b[i + 1]) + Math.Abs(a[i + 2] - b[i + 2]) > 48 && ++n > GridTolerance) return true;
    return false;
  }
  static Dict Still(long avoid, bool reset) {
    var now = Grid(Front(avoid));
    if (reset) { gridBase = gridLast = now; return new Dict(); }
    var r = new Dict { { "changed", Differs(gridBase, now) }, { "moving", Differs(gridLast, now) } };
    gridLast = now;
    return r;
  }

  // Onde há conteúdo no monitor: um algarismo por quadradinho, de 0 (liso) a 9 (texto, ícones), pela diferença entre o ponto mais claro e o mais escuro.
  const int Cell = 5;
  static Dict Detail(Rectangle b) {
    var px = Grid(b);
    int cols = GridW / Cell, rows = GridH / Cell;
    var cells = new StringBuilder(cols * rows);
    for (int r = 0; r < rows; r++) for (int c = 0; c < cols; c++) {
      int min = 255, max = 0;
      for (int y = r * Cell; y < (r + 1) * Cell; y++) for (int x = c * Cell; x < (c + 1) * Cell; x++) {
        int i = (y * GridW + x) * 4, v = (px[i] * 11 + px[i + 1] * 59 + px[i + 2] * 30) / 100;
        min = Math.Min(min, v); max = Math.Max(max, v);
      }
      cells.Append((char)('0' + Math.Min(9, (max - min) / 16)));
    }
    return new Dict { { "cols", cols }, { "rows", rows }, { "cells", cells.ToString() } };
  }

  // O que há no ponto (ou com o foco): o que vai receber o clique ou o texto, e se é um campo de senha.
  // Com name/type, "match" diz se o controle esperado está mesmo ali (ele próprio ou o que o contém).
  // value: devolve também o valor do controle (até 20000 caracteres), para conferir o que foi digitado. Nunca o de um campo de senha.
  static Dict Probe(Func<AutomationElement> find, IntPtr hwnd, string name = "", string type = "", bool value = false) {
    var r = new Dict { { "hwnd", (long)hwnd }, { "title", Title(hwnd) }, { "process", Proc(hwnd) }, { "known", false },
      { "name", "" }, { "type", "" }, { "help", "" }, { "password", false } };
    var t = Task.Run(() => {
      var el = find();
      if (el == null) return null;
      var d = new Dict();
      var pick = el;
      if (type != "") {
        bool match = false; var up = el;
        for (int i = 0; i < 8 && up != null && !match; i++) {
          match = Kind(up.Current.ControlType) == type && Clean(up.Current.Name, 100) == name;
          if (!match) up = TreeWalker.ControlViewWalker.GetParent(up);
        }
        d["match"] = match;
      }
      // o clique pode cair no texto/ícone de dentro do botão: sobe até o controle clicável
      for (int i = 0; i < 4 && el != null; i++) {
        var ct = el.Current.ControlType;
        if (ct == ControlType.Button || ct == ControlType.Hyperlink || ct == ControlType.MenuItem || ct == ControlType.SplitButton
          || ct == ControlType.ListItem || ct == ControlType.TabItem || ct == ControlType.CheckBox || ct == ControlType.Edit) { pick = el; break; }
        el = TreeWalker.ControlViewWalker.GetParent(el);
      }
      var c = pick.Current;
      d["name"] = c.Name ?? ""; d["type"] = Kind(c.ControlType);
      d["help"] = ((c.HelpText ?? "") + " " + (c.AutomationId ?? "")).Trim(); d["password"] = c.IsPassword; d["known"] = true;
      if (value && !c.IsPassword) {
        object vp;
        if (pick.TryGetCurrentPattern(ValuePattern.Pattern, out vp)) { var v = ((ValuePattern)vp).Current.Value ?? ""; d["value"] = v.Length > 20000 ? v.Substring(v.Length - 20000) : v; }
      }
      return d;
    });
    try { if (t.Wait(1500) && t.Result != null) foreach (var kv in t.Result) r[kv.Key] = kv.Value; } catch { }
    return r;
  }

  static Dict Windows(long avoid) {
    var list = new List<Dict>(); var procs = new Dictionary<uint, string>(); // achar o nome do processo é o que demora: uma vez por programa
    Native.EnumWindows((h, l) => {
      string t = Title(h); int cloaked = 0;
      Native.DwmGetWindowAttribute(h, 14, out cloaked, 4);
      if (Native.IsWindowVisible(h) && t != "" && cloaked == 0 && (long)h != avoid) {
        uint pid = Pid(h); if (!procs.ContainsKey(pid)) procs[pid] = Proc(h);
        list.Add(new Dict { { "hwnd", (long)h }, { "title", t }, { "process", procs[pid] }, { "minimized", Native.IsIconic(h) } });
      }
      return true;
    }, IntPtr.Zero);
    return new Dict { { "windows", list } };
  }

  // ---- abas dos navegadores: título de cada uma e o endereço da que está à frente em cada janela (o das outras eles não mostram a ninguém de fora).
  // Só a moldura da janela: nunca entra na página (Document), então o que está escrito ou digitado nela não é lido.
  static readonly HashSet<string> Browsers = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "chrome", "msedge", "firefox", "brave", "opera", "vivaldi" };
  // janela anônima: o Chrome não diz no título, só no nome da moldura e no botão do perfil
  static readonly System.Text.RegularExpressions.Regex Private = new System.Text.RegularExpressions.Regex(@"an[oôó]nim|incognit|inkognito|inprivate|privativ|privad[ao]\b|\bprivate\b|priv[ée]e", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
  const int MaxNodes = 500, MaxTabs = 100;
  static Dict Tabs(int limit) {
    var found = new List<IntPtr>();
    Native.EnumWindows((h, l) => {
      int cloaked; Native.DwmGetWindowAttribute(h, 14, out cloaked, 4);
      if (Native.IsWindowVisible(h) && cloaked == 0 && Title(h) != "" && Browsers.Contains(Proc(h))) found.Add(h);
      return true;
    }, IntPtr.Zero);
    var jobs = found.ConvertAll(h => Task.Run(() => Frame(h)));
    try { Task.WaitAll(jobs.ToArray(), limit); } catch { }
    var list = new List<Dict>();
    // sem resposta a tempo não se sabe se a janela é anônima: vai sem "read", e quem pediu não usa nem o título dela
    for (int i = 0; i < jobs.Count; i++) { var d = jobs[i].Status == TaskStatus.RanToCompletion ? jobs[i].Result : new Dict { { "read", false } }; d["hwnd"] = (long)found[i]; list.Add(d); }
    return new Dict { { "windows", list } };
  }
  static Dict Frame(IntPtr h) {
    var cache = new CacheRequest { TreeScope = TreeScope.Element | TreeScope.Children };
    foreach (var p in new[] { AutomationElement.NameProperty, AutomationElement.ControlTypeProperty, AutomationElement.ClassNameProperty, AutomationElement.AutomationIdProperty, AutomationElement.HasKeyboardFocusProperty,
      AutomationElement.IsPasswordProperty, ValuePattern.ValueProperty, SelectionItemPattern.IsSelectedProperty }) cache.Add(p);
    var tabs = new List<Dict>(); string address = null; bool hidden = Private.IsMatch(Title(h)), whole = true; int nodes = 0;
    var next = new Queue<AutomationElement>();
    using (cache.Activate()) next.Enqueue(AutomationElement.FromHandle(h));
    while (next.Count > 0) {
      if (++nodes > MaxNodes) { whole = false; break; }
      var e = next.Dequeue();
      // o que veio com o pai não traz os filhos: pede de novo, com eles
      AutomationElementCollection kids;
      try { if (nodes > 1) e = e.GetUpdatedCache(cache); kids = e.CachedChildren; } catch { whole = false; continue; }
      foreach (AutomationElement k in kids) {
        var c = k.Cached; var type = c.ControlType; string cls = c.ClassName ?? "";
        if (type == ControlType.Document) continue;
        if ((cls == "BrowserRootView" || cls.EndsWith("AvatarToolbarButton")) && Private.IsMatch(c.Name ?? "")) hidden = true;
        if (type == ControlType.TabItem) {
          object on = k.GetCachedPropertyValue(SelectionItemPattern.IsSelectedProperty, true);
          if (tabs.Count < MaxTabs) tabs.Add(new Dict { { "title", Clean(c.Name, 200) }, { "active", on is bool && (bool)on } });
          continue;
        }
        if (type == ControlType.Edit || c.AutomationId == "urlbar-input") {
          // com o foco nela, o usuário pode estar digitando: não é o endereço da página
          if (address == null && (cls == "OmniboxViewViews" || c.AutomationId == "urlbar-input") && !c.IsPassword && !c.HasKeyboardFocus) address = Clean(k.GetCachedPropertyValue(ValuePattern.ValueProperty, true) as string, 2000);
          continue;
        }
        if (type != ControlType.Button && type != ControlType.Text && type != ControlType.Image && type != ControlType.MenuItem) next.Enqueue(k);
      }
    }
    // sem a moldura inteira, pode ter faltado justo o aviso de que é anônima
    if (hidden || !whole) return new Dict { { "read", whole }, { "private", hidden } };
    return new Dict { { "read", true }, { "private", false }, { "tabs", tabs }, { "address", address ?? "" } };
  }

  static bool Activate(IntPtr h) {
    if (Native.IsIconic(h)) Native.ShowWindow(h, 9);
    uint pid, target = Native.GetWindowThreadProcessId(Native.GetForegroundWindow(), out pid), me = Native.GetCurrentThreadId();
    bool joined = target != me && Native.AttachThreadInput(me, target, true);
    try { Native.BringWindowToTop(h); Native.SetForegroundWindow(h); } finally { if (joined) Native.AttachThreadInput(me, target, false); }
    Thread.Sleep(120);
    return Native.GetForegroundWindow() == h;
  }
}

static class Native {
  [StructLayout(LayoutKind.Sequential)] public struct WAVEFORMATEX { public ushort tag, channels; public uint rate, bytesPerSec; public ushort align, bits, extra; }
  [StructLayout(LayoutKind.Sequential)] public struct WAVEHDR { public IntPtr data; public uint length, recorded; public IntPtr user; public uint flags, loops; public IntPtr next, reserved; }
  [DllImport("winmm.dll")] public static extern int waveInOpen(out IntPtr h, int device, ref WAVEFORMATEX f, IntPtr cb, IntPtr inst, int flags);
  [DllImport("winmm.dll")] public static extern int waveInPrepareHeader(IntPtr h, IntPtr head, int size);
  [DllImport("winmm.dll")] public static extern int waveInAddBuffer(IntPtr h, IntPtr head, int size);
  [DllImport("winmm.dll")] public static extern int waveInStart(IntPtr h);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("winmm.dll")] public static extern uint timeBeginPeriod(uint ms);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] public static extern int SetStretchBltMode(IntPtr dc, int mode);
  [DllImport("gdi32.dll")] public static extern bool StretchBlt(IntPtr d, int x, int y, int w, int h, IntPtr s, int sx, int sy, int sw, int sh, uint op);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int left, top, right, bottom; }
  [DllImport("user32.dll")] static extern bool ClipCursor(ref RECT r);
  [DllImport("user32.dll")] static extern bool ClipCursor(IntPtr none);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool on);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern short VkKeyScan(char c);
  [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint c, uint t);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] i, int size);

  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public int data; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }

  static void Push(params INPUT[] a) {
    if (SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))) != a.Length)
      throw new Exception("O Windows bloqueou a entrada (janela de administrador ou tela protegida?).");
  }
  static INPUT M(int dx, int dy, uint flags, int data) { var i = new INPUT { type = 0 }; i.u.mi = new MOUSEINPUT { dx = dx, dy = dy, flags = flags, data = data }; return i; }
  public static void Hold(int x, int y) { var r = new RECT { left = x, top = y, right = x + 1, bottom = y + 1 }; ClipCursor(ref r); }
  public static void Release() { ClipCursor(IntPtr.Zero); }
  // Posição e botão no mesmo evento. O Windows solta o mouse quando a janela em foco muda (o próprio clique faz isso): prende de novo.
  public static void MouseAt(int x, int y, uint flags, int data) { Hold(x, y); Pointer(x, y, flags, data); }
  public static void Pointer(int x, int y, uint flags, int data) {
    int left = GetSystemMetrics(76), top = GetSystemMetrics(77), w = GetSystemMetrics(78), h = GetSystemMetrics(79); // todos os monitores
    int ax = (int)(((long)(x - left) * 65536 + w - 1) / w), ay = (int)(((long)(y - top) * 65536 + h - 1) / h);
    Push(M(ax, ay, 0x0001 | 0x4000 | 0x8000 | flags, data));
  }
  static INPUT K(ushort vk, ushort scan, uint flags) { var i = new INPUT { type = 1 }; i.u.ki = new KEYBDINPUT { vk = vk, scan = scan, flags = flags }; return i; }
  public static void Key(ushort vk, bool up) {
    bool ext = (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5D || vk == 0x2C;
    Push(K(vk, (ushort)MapVirtualKey(vk, 0), (up ? 2u : 0u) | (ext ? 1u : 0u)));
  }
  public static void Scan(int scan, bool ext, bool up) { Push(K(0, (ushort)scan, 8u | (up ? 2u : 0u) | (ext ? 1u : 0u))); }
  public static void Char(char c) {
    if (c == '\r') return;
    if (c == '\n') { Key(0x0D, false); Key(0x0D, true); return; }
    if (c == '\t') { Key(0x09, false); Key(0x09, true); return; }
    Push(K(0, c, 4), K(0, c, 6));
  }
  // n caracteres (sem Enter nem Tab) num SendInput só: o Windows os põe na fila juntos e na ordem
  public static void Chars(string s, int from, int n) {
    var a = new INPUT[n * 2];
    for (int i = 0; i < n; i++) { char c = s[from + i]; a[2 * i] = K(0, c, 4); a[2 * i + 1] = K(0, c, 6); }
    Push(a);
  }
}
