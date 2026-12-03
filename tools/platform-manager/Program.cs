using System.Diagnostics;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace VisionPlatformManager;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        string root = AppContext.BaseDirectory;
        if (args.Length == 1 && args[0] == "--self-test")
        {
            if (!File.Exists(Path.Combine(root, "runtime", "node.exe")) ||
                !File.Exists(Path.Combine(root, "scripts", "platform-local.mjs")) ||
                !File.Exists(Path.Combine(root, "scripts", "platform-local-rehearsal.mjs")) ||
                !File.Exists(Path.Combine(root, "dockerignore.template")) ||
                !File.Exists(Path.Combine(root, "compose.platform.local.yml")) ||
                !File.Exists(Path.Combine(root, "apps", "web", "family-backend.json")) ||
                !File.Exists(Path.Combine(root, "services", "api", "src", "platform", "start.js"))) return 1;
            if (TailscaleDiscovery.OriginFromStatus("{\"BackendState\":\"Running\",\"Self\":{\"DNSName\":\"family.example.ts.net.\"}}") != "https://family.example.ts.net" ||
                TailscaleDiscovery.OriginFromStatus("{\"BackendState\":\"Stopped\",\"Self\":{\"DNSName\":\"family.example.ts.net.\"}}") != null ||
                TailscaleDiscovery.OriginFromStatus("{\"BackendState\":\"Running\",\"Self\":{\"DNSName\":\"evil.ts.net.example.com.\"}}") != null ||
                TailscaleDiscovery.OriginFromStatus("not json") != null ||
                !TailscaleDiscovery.IsValidOrigin("https://family.example.ts.net") ||
                TailscaleDiscovery.IsValidOrigin("http://family.example.ts.net") ||
                TailscaleDiscovery.IsValidOrigin("https://family.example.ts.net/path") ||
                !TailscaleDiscovery.IsEmptyServeConfig("null") ||
                !TailscaleDiscovery.IsEmptyServeConfig("{}") ||
                TailscaleDiscovery.IsEmptyServeConfig("{\"TCP\":{\"443\":{\"HTTPS\":true}}}") ||
                TailscaleDiscovery.IsEmptyServeConfig("{\"Foreground\":{\"other\":{}}}") ||
                TailscaleDiscovery.IsEmptyServeConfig("not json") ||
                !TailscaleDiscovery.HasExpectedFunnel("{\"Foreground\":{\"session\":{\"TCP\":{\"443\":{\"HTTPS\":true}},\"Web\":{\"family.example.ts.net:443\":{\"Handlers\":{\"/\":{\"Proxy\":\"http://127.0.0.1:4402\"}}}},\"AllowFunnel\":{\"family.example.ts.net:443\":true}}}}", "https://family.example.ts.net") ||
                TailscaleDiscovery.HasExpectedFunnel("{}", "https://family.example.ts.net") ||
                TailscaleDiscovery.SafeApprovalUrl("https://evil.example/test") != null ||
                TailscaleDiscovery.SafeApprovalUrl("https://login.tailscale.com.evil.example/") != null ||
                TailscaleDiscovery.SafeApprovalUrl("https://user@login.tailscale.com/") != null ||
                TailscaleDiscovery.SafeApprovalUrl("https://login.tailscale.com/f/funnel") == null ||
                !PortDiagnostics.RelevantPorts(new[] { 9001, 1234, 4402 }, false).SequenceEqual(new[] { 9001 }) ||
                !PortDiagnostics.RelevantPorts(new[] { 9001, 4402 }, true).SequenceEqual(new[] { 9001, 4402 })) return 1;
            try
            {
                using Process p = Process.Start(new ProcessStartInfo(Path.Combine(root, "runtime", "node.exe"), "--version") { UseShellExecute = false, CreateNoWindow = true })!;
                p.WaitForExit();
                return p.ExitCode;
            }
            catch { return 1; }
        }
        ApplicationConfiguration.Initialize();
        Application.Run(new ManagerForm(root));
        return 0;
    }
}

// Read only the local Tailscale node identity; discovery does not enable Funnel,
// install anything, change policy, or verify that an HTTPS endpoint is live.
internal static class TailscaleDiscovery
{
    public static bool IsValidOrigin(string? origin)
    {
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri) || uri.Scheme != "https" || !uri.IsDefaultPort ||
            uri.UserInfo != "" || uri.AbsolutePath != "/" || uri.Query != "" || uri.Fragment != "" ||
            uri.GetLeftPart(UriPartial.Authority) != origin) return false;
        return uri.Host.Length <= 253 && Regex.IsMatch(uri.Host, @"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}ts\.net$", RegexOptions.CultureInvariant);
    }
    public static bool IsEmptyServeConfig(string status)
    {
        try
        {
            using var doc = JsonDocument.Parse(status);
            return doc.RootElement.ValueKind == JsonValueKind.Null ||
                (doc.RootElement.ValueKind == JsonValueKind.Object && !doc.RootElement.EnumerateObject().Any());
        }
        catch (JsonException) { return false; }
    }
    // Inspect only the expected host, port, route and target, including a
    // foreground session; existence is not proof of public connectivity.
    public static bool HasExpectedFunnel(string status, string? origin)
    {
        if (!IsValidOrigin(origin)) return false;
        try
        {
            using var doc = JsonDocument.Parse(status);
            string hostPort = new Uri(origin!).Host + ":443";
            bool Match(JsonElement config)
            {
                if (config.ValueKind != JsonValueKind.Object ||
                    !config.TryGetProperty("TCP", out var tcp) || tcp.ValueKind != JsonValueKind.Object ||
                    !tcp.TryGetProperty("443", out var port) || port.ValueKind != JsonValueKind.Object ||
                    !port.TryGetProperty("HTTPS", out var https) || https.ValueKind != JsonValueKind.True ||
                    !config.TryGetProperty("AllowFunnel", out var funnel) || funnel.ValueKind != JsonValueKind.Object ||
                    !funnel.TryGetProperty(hostPort, out var allow) || allow.ValueKind != JsonValueKind.True ||
                    !config.TryGetProperty("Web", out var web) || web.ValueKind != JsonValueKind.Object ||
                    !web.TryGetProperty(hostPort, out var host) || host.ValueKind != JsonValueKind.Object ||
                    !host.TryGetProperty("Handlers", out var handlers) || handlers.ValueKind != JsonValueKind.Object ||
                    !handlers.TryGetProperty("/", out var handler) || handler.ValueKind != JsonValueKind.Object ||
                    !handler.TryGetProperty("Proxy", out var proxy) || proxy.ValueKind != JsonValueKind.String) return false;
                return (proxy.GetString() ?? "").TrimEnd('/') == "http://127.0.0.1:4402";
            }
            var root = doc.RootElement;
            if (Match(root)) return true;
            return root.ValueKind == JsonValueKind.Object && root.TryGetProperty("Foreground", out var foreground) &&
                foreground.ValueKind == JsonValueKind.Object && foreground.EnumerateObject().Any(session => Match(session.Value));
        }
        catch (JsonException) { return false; }
    }
    // The CLI may print a one-use approval link. It is sensitive: show only an
    // explicit button for official domains, and never print/store the URL.
    public static string? SafeApprovalUrl(string? text)
    {
        if (String.IsNullOrEmpty(text) || text.Length > 2048) return null;
        if (!Uri.TryCreate(text, UriKind.Absolute, out var uri) || uri.Scheme != "https" || !uri.IsDefaultPort ||
            uri.UserInfo != "" || !(uri.Host == "login.tailscale.com" || uri.Host == "tailscale.com" || uri.Host == "www.tailscale.com")) return null;
        return uri.AbsoluteUri;
    }
    public static string? OriginFromStatus(string status)
    {
        try
        {
            using var doc = JsonDocument.Parse(status);
            var root = doc.RootElement;
            if (root.GetProperty("BackendState").GetString() != "Running") return null;
            string? dns = root.GetProperty("Self").GetProperty("DNSName").GetString();
            if (dns == null || !dns.EndsWith('.')) return null;
            string host = dns[..^1].ToLowerInvariant();
            if (host.Length > 253 || !Regex.IsMatch(host, @"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}ts\.net$", RegexOptions.CultureInvariant)) return null;
            return "https://" + host;
        }
        catch (JsonException) { return null; }
        catch (InvalidOperationException) { return null; }
        catch (KeyNotFoundException) { return null; }
    }
}

internal static class PortDiagnostics
{
    // Called only after a failed start, so existing listeners are clues, not
    // proof of the failing process or permission to stop it.
    public static int[] RelevantPorts(IEnumerable<int> listening, bool pages)
    {
        var occupied = listening.ToHashSet();
        return (pages ? new[] { 9001, 4400, 4402 } : new[] { 9001, 4400 }).Where(occupied.Contains).ToArray();
    }
}

internal sealed class ManagerForm : Form
{
    private readonly string root;
    private readonly TextBox output = new() { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, Dock = DockStyle.Fill, Font = new Font("Consolas", 10), BackColor = Color.White };
    private readonly FlowLayoutPanel buttons = new() { Dock = DockStyle.Top, AutoSize = true, WrapContents = true, Padding = new Padding(8) };
    private bool busy;
    private Process? familyTunnel;
    private readonly object approvalLock = new();
    private string? approvalUrl;

    public ManagerForm(string root)
    {
        this.root = root;
        Text = "Vision v2 — локальный тестовый сервер";
        Width = 940; Height = 680; MinimumSize = new Size(680, 480);
        var note = new Label { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(12), Text = "Семейный режим экспериментален. Доступ извне выключен до отдельного подтверждения.\nНужен запущенный Docker Desktop (Linux containers). Открытый режим включается отдельно." };
        AddButton("Запустить технический режим", async () => await StartStack(false));
        AddButton("Запустить семейный режим", async () => await StartStack(true));
        AddButton("Подготовить подключение Pages", async () => await StartStack(true, pages: true));
        AddButton("Открыть регистрацию и загрузку", async () => await StartStack(true, pages: true, creators: true));
        AddButton("Проверить шлюз Pages", async () => await CheckPagesGateway());
        AddButton("Проверить HTTPS", async () => await CheckFamilyHttps());
        AddButton("Включить доступ извне", async () => await StartFamilyTunnel());
        AddButton("Выключить доступ извне", () => { StopFamilyTunnel(); return Task.CompletedTask; });
        AddButton("Статус туннеля", async () => await CheckTunnelStatus());
        AddButton("Подтверждение Tailscale", () => { OpenTunnelApproval(); return Task.CompletedTask; });
        AddButton("Скачать Tailscale", () => { OpenTailscaleDownload(); return Task.CompletedTask; });
        AddButton("Узнать адрес без домена", async () => await DiscoverTailscaleAddress());
        AddButton("Создать код регистрации", async () => await CreateInvitation());
        AddButton("Открыть Vision на этом ПК", () => { OpenLocalFamily(); return Task.CompletedTask; });
        AddButton("Статус", async () => await RunCommand("status"));
        AddButton("Проверить API", async () => await CheckHealth());
        AddButton("Резервная копия", async () => await Backup());
        AddButton("Проверить восстановление", async () => await RehearseRestore(false));
        AddButton("Тест восстановления с файлом", async () => await RehearseRestore(true));
        AddButton("Остановить", async () => { if (StopFamilyTunnel()) await RunCommand("down"); });
        AddButton("Очистить экран", () => { output.Clear(); return Task.CompletedTask; });
        Controls.Add(output); Controls.Add(buttons); Controls.Add(note);
        Write("Рабочая папка: " + root);
        Write("Секреты и данные не отправляются разработчикам. Не публикуйте .env.platform.local и резервные копии.");
        Audit("manager_opened");
    }
    private void AddButton(string text, Func<Task> action)
    {
        var button = new Button { Text = text, AutoSize = true, Margin = new Padding(4), Padding = new Padding(8, 4, 8, 4) };
        button.Click += async (_, _) => {
            if (busy) return;
            busy = true; buttons.Enabled = false;
            try { await action(); } catch (Exception error) { Write("ОШИБКА: " + error.Message); }
            finally { busy = false; buttons.Enabled = true; }
        };
        buttons.Controls.Add(button);
    }
    private void Write(string message)
    {
        if (IsDisposed || Disposing) return;
        if (InvokeRequired) { BeginInvoke((Action)(() => Write(message))); return; }
        output.AppendText(message + Environment.NewLine);
    }
    // Only fixed event names and numeric exit statuses are persisted. Never
    // persist process output, tokens, invitation codes, URLs or user data.
    private void Audit(string eventName, int? exitCode = null)
    {
        try
        {
            string directory = Path.Combine(root, "logs");
            Directory.CreateDirectory(directory);
            string entry = DateTimeOffset.UtcNow.ToString("O") + " " + eventName + (exitCode.HasValue ? " exit=" + exitCode.Value : "") + Environment.NewLine;
            File.AppendAllText(Path.Combine(directory, "manager-" + DateTime.UtcNow.ToString("yyyy-MM-dd") + ".log"), entry, Encoding.UTF8);
        }
        catch { Write("Не удалось записать журнал операций. Проверьте права на папку logs."); }
    }
    private async Task StartStack(bool family, bool pages = false, bool creators = false)
    {
        if (familyTunnel != null && !familyTunnel.HasExited) { Write("Сначала выключите доступ извне, прежде чем менять режим сервера."); return; }
        if (creators)
        {
            var publicConfirm = MessageBox.Show(this,
                "Открытая регистрация и загрузка позволят любому человеку создать аккаунт и отправить файлы на этот ПК после включения туннеля. " +
                "Экспериментальная обработка медиа не прошла независимую проверку безопасности; возможны вредоносные файлы, злоупотребления и заполнение диска. " +
                "Квоты не устраняют все риски. Сначала сохраните проверенную резервную копию. Продолжить?",
                "Открытый режим — эксперимент", MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
            if (publicConfirm != DialogResult.Yes) return;
        }
        if (family && !creators)
        {
            var confirm = MessageBox.Show(this,
                "Экспериментальный семейный режим включит загрузки и регистрацию только по одноразовому коду на этом компьютере. " +
                "Для обновления базы нужна заранее проверенная резервная копия. Интернет-доступ и HTTPS не настроены. " +
                "Не открывайте порты на роутере или в брандмауэре. " +
                (pages ? "Будет дополнительно запущен локальный шлюз Pages: он не создаёт HTTPS-туннель и не публикует сайт. " : "") + "Продолжить?",
                "Локальный семейный режим", MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
            if (confirm != DialogResult.Yes) return;
        }
        string ignoreFile = Path.Combine(root, ".dockerignore");
        string ignoreTemplate = Path.Combine(root, "dockerignore.template");
        if (!File.Exists(ignoreFile))
        {
            if (!File.Exists(ignoreTemplate)) throw new FileNotFoundException("Не найден dockerignore.template. Распакуйте архив полностью.");
            File.Copy(ignoreTemplate, ignoreFile, overwrite: false);
            Write("Создан .dockerignore для защиты локальных данных при сборке Docker.");
        }
        if (!File.Exists(Path.Combine(root, ".env.platform.local")))
        {
            Write("Создание локальных секретов...");
            if (!await RunCommand("init")) return;
        }
        Write("Запуск сервисов. Первый запуск может занять несколько минут...");
        if (await RunCommand(creators ? "up-public-creators" : pages ? "up-family-gateway" : family ? "up-family" : "up"))
        {
            await CheckHealth();
            if (pages) await CheckPagesGateway();
        }
        else DiagnosePortConflicts(pages);
    }
    private void DiagnosePortConflicts(bool pages)
    {
        try
        {
            int[] ports = PortDiagnostics.RelevantPorts(IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Select(endpoint => endpoint.Port), pages);
            if (ports.Length == 0) return;
            Write("Проверка после ошибки: обнаружены слушающие TCP-порты " + string.Join(", ", ports) + ". Это возможная причина, но не определяет владельца порта.");
            Write("Возможно, запущена предыдущая копия Vision. В её окне нажмите «Остановить» или проверьте порт в Docker Desktop; чужие программы не останавливайте без проверки.");
            Write("Папки и Docker volumes не удаляйте. Другие папки могут использовать отдельные базы; для переноса нужна проверенная резервная копия.");
            Audit("port_conflict_hint");
        }
        catch (System.Net.NetworkInformation.NetworkInformationException) { Write("Не удалось проверить занятые порты. Посмотрите исходную ошибку Docker выше."); }
    }
    private void OpenLocalFamily()
    {
        Process.Start(new ProcessStartInfo("http://127.0.0.1:4400/family") { UseShellExecute = true });
        Write("Открыта локальная страница Vision. Если она недоступна, запустите семейный режим.");
    }
    private async Task CreateInvitation()
    {
        var confirm = MessageBox.Show(this,
            "Будет создан одноразовый код на 72 часа с квотой 20 ГиБ и 200 загрузок в месяц. " +
            "Он позволяет одному человеку самостоятельно создать аккаунт, но не даёт доступ к альбому. " +
            "Передайте код только доверенному человеку по защищённому каналу. Продолжить?",
            "Код регистрации", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
        if (confirm != DialogResult.Yes) return;
        string node = Path.Combine(root, "runtime", "node.exe");
        string script = Path.Combine(root, "scripts", "platform-local.mjs");
        var info = new ProcessStartInfo(node) { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
        info.ArgumentList.Add(script); info.ArgumentList.Add("family-invite");
        using var process = Process.Start(info) ?? throw new InvalidOperationException("Не удалось создать код.");
        var outputTask = process.StandardOutput.ReadToEndAsync();
        var errorTask = process.StandardError.ReadToEndAsync();
        await process.WaitForExitAsync();
        string code = (await outputTask).Trim();
        await errorTask; // Never copy stderr or secret stdout into the visible log.
        if (process.ExitCode != 0 || !System.Text.RegularExpressions.Regex.IsMatch(code, "^[A-Za-z0-9_-]{43}$"))
        {
            Write("Не удалось создать код. Запустите семейный режим и проверьте состояние API.");
            return;
        }
        using var dialog = new Form { Text = "Одноразовый код регистрации", StartPosition = FormStartPosition.CenterParent, Width = 590, Height = 230, MinimizeBox = false, MaximizeBox = false, FormBorderStyle = FormBorderStyle.FixedDialog };
        var explanation = new Label { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(12), Text = "Код показывается только сейчас. Не отправляйте его в общий чат.\nДействует 72 часа и позволяет создать один аккаунт." };
        var value = new TextBox { Dock = DockStyle.Top, ReadOnly = true, Text = code, Margin = new Padding(12), Font = new Font("Consolas", 12) };
        var close = new Button { Text = "Закрыть", Dock = DockStyle.Bottom, Height = 38, DialogResult = DialogResult.OK };
        dialog.Controls.Add(close); dialog.Controls.Add(value); dialog.Controls.Add(explanation);
        dialog.AcceptButton = close;
        dialog.ShowDialog(this);
        Audit("family_invitation_created");
        Write("Одноразовый код регистрации создан; его значение не записано в журнал.");
    }
    private async Task Backup()
    {
        var confirm = MessageBox.Show(this,
            "На время создания копии API и обработчик будут остановлены, затем запущены снова. " +
            "Копия будет содержать приватные данные и сохранится в backups\\platform-v2 внутри рабочей папки. Продолжить?",
            "Резервная копия Vision v2", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
        if (confirm != DialogResult.Yes) return;
        Write("Создание резервной копии; не закрывайте программу и Docker Desktop...");
        if (await RunCommand("backup"))
        {
            Write("Копия создана. Проверка хешей выполнена, но проверка восстановления ещё необходима.");
            await CheckHealth();
        }
        else Write("Копия не подтверждена. Проверьте журнал и состояние сервисов.");
    }
    private async Task RehearseRestore(bool syntheticStorage)
    {
        using var picker = new FolderBrowserDialog { Description = "Выберите папку резервной копии, содержащую manifest.json", UseDescriptionForTitle = true };
        string backups = Path.Combine(root, "backups", "platform-v2");
        if (Directory.Exists(backups)) picker.InitialDirectory = backups;
        if (picker.ShowDialog(this) != DialogResult.OK) return;
        if (!File.Exists(Path.Combine(picker.SelectedPath, "manifest.json")))
        {
            Write("Выберите конкретную папку копии с файлом manifest.json.");
            return;
        }
        var confirm = MessageBox.Show(this,
            "Проверка создаст отдельные временные контейнеры и данные Docker, восстановит туда выбранную копию, а затем удалит временный контур. " +
            "Текущий сервер и его данные не должны измениться. " +
            (syntheticStorage ? "Во временный контур будет добавлен тестовый файл и выполнено ещё одно восстановление. " : "") +
            "Потребуется свободное место и несколько минут. Продолжить?",
            "Изолированная проверка восстановления", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
        if (confirm != DialogResult.Yes) return;
        Write("Проверка восстановления в изолированном контуре. Не закрывайте программу и Docker Desktop...");
        bool ok = await RunCommand("rehearsal", "platform-local-rehearsal.mjs", picker.SelectedPath, syntheticStorage ? "--synthetic-storage" : null);
        Write(ok ? "Изолированная проверка завершена. Это не проверка публичного сервиса." : "Проверка не завершена. Проверьте журнал; исходную копию не удаляйте.");
    }
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (busy && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            MessageBox.Show(this, "Дождитесь завершения текущей операции.", "Vision v2", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
        if (!e.Cancel && !StopFamilyTunnel() && e.CloseReason == CloseReason.UserClosing) e.Cancel = true;
        base.OnFormClosing(e);
    }
    private async Task<bool> RunCommand(string command, string scriptName = "platform-local.mjs", string? argument = null, string? option = null)
    {
        string node = Path.Combine(root, "runtime", "node.exe");
        string script = Path.Combine(root, "scripts", scriptName);
        if (!File.Exists(node) || !File.Exists(script)) throw new FileNotFoundException("Архив распакован не полностью: отсутствует Node или скрипт. Распакуйте архив целиком.");
        var info = new ProcessStartInfo(node) { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
        info.ArgumentList.Add(script);
        if (argument is null) info.ArgumentList.Add(command);
        else info.ArgumentList.Add(argument);
        if (option is not null) info.ArgumentList.Add(option);
        using var process = new Process { StartInfo = info, EnableRaisingEvents = true };
        process.OutputDataReceived += (_, e) => { if (e.Data != null) Write(e.Data); };
        process.ErrorDataReceived += (_, e) => { if (e.Data != null) Write(e.Data); };
        Audit("command_started_" + command);
        if (!process.Start()) { Audit("command_start_failed_" + command); throw new InvalidOperationException("Не удалось запустить процесс."); }
        process.BeginOutputReadLine(); process.BeginErrorReadLine();
        await process.WaitForExitAsync();
        process.WaitForExit(); // drain redirected output callbacks
        Audit("command_finished_" + command, process.ExitCode);
        Write($"Команда {command}: код завершения {process.ExitCode}.");
        return process.ExitCode == 0;
    }
    private void OpenTailscaleDownload()
    {
        MessageBox.Show(this, "Откроется официальный сайт Tailscale. Установите программу и войдите в свой аккаунт на этом ПК. Установка и вход не включают Funnel и не публикуют Vision. На iPhone приложение не потребуется для будущего публичного HTTPS-доступа.", "Подготовка адреса", MessageBoxButtons.OK, MessageBoxIcon.Information);
        Process.Start(new ProcessStartInfo("https://tailscale.com/download/windows") { UseShellExecute = true });
        Audit("tailscale_download_opened");
    }
    private async Task DiscoverTailscaleAddress()
    {
        string exe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Tailscale", "tailscale.exe");
        if (!File.Exists(exe))
        {
            Write("Tailscale не найден. Установите его с официального сайта и войдите в аккаунт на этом ПК.");
            return;
        }
        var info = new ProcessStartInfo(exe) { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
        info.ArgumentList.Add("status"); info.ArgumentList.Add("--json"); info.ArgumentList.Add("--peers=false");
        using var process = Process.Start(info) ?? throw new InvalidOperationException("Не удалось проверить Tailscale.");
        var stdout = process.StandardOutput.ReadToEndAsync();
        var stderr = process.StandardError.ReadToEndAsync();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        try { await process.WaitForExitAsync(timeout.Token); }
        catch (OperationCanceledException)
        {
            try { process.Kill(entireProcessTree: true); } catch (InvalidOperationException) { }
            Write("Проверка Tailscale не завершилась. Убедитесь, что приложение запущено, и повторите.");
            Audit("tailscale_status_timeout");
            return;
        }
        string json = await stdout;
        await stderr; // Status may include private device data; never show or log it.
        string? origin = process.ExitCode == 0 ? TailscaleDiscovery.OriginFromStatus(json) : null;
        Audit("tailscale_status_checked", process.ExitCode);
        if (origin == null)
        {
            Write("Не удалось получить адрес ts.net. Проверьте вход в Tailscale и включённый MagicDNS, затем повторите.");
            return;
        }
        using var dialog = new Form { Text = "Адрес для будущего HTTPS", StartPosition = FormStartPosition.CenterParent, Width = 650, Height = 265, MinimizeBox = false, MaximizeBox = false, FormBorderStyle = FormBorderStyle.FixedDialog };
        var explanation = new Label { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(12), Text = "Адрес устройства определён. Эта проверка не показывает состояние туннеля или доступность извне.\nЧтобы проверить туннель, нажмите «Статус туннеля» и «Проверить HTTPS».\nНе отправляйте коды и пароли." };
        var value = new TextBox { Dock = DockStyle.Top, ReadOnly = true, Text = origin, Font = new Font("Consolas", 12) };
        var close = new Button { Text = "Закрыть", Dock = DockStyle.Bottom, Height = 38, DialogResult = DialogResult.OK };
        dialog.Controls.Add(close); dialog.Controls.Add(value); dialog.Controls.Add(explanation);
        dialog.AcceptButton = close;
        dialog.ShowDialog(this);
        Write("Адрес определён; состояние туннеля этой кнопкой не проверялось. Значение не записано в журнал.");
    }
    private async Task<string?> ReadTailscaleStatus(string exe, params string[] arguments)
    {
        var info = new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
        foreach (string arg in arguments) info.ArgumentList.Add(arg);
        using var process = Process.Start(info) ?? throw new InvalidOperationException("Не удалось проверить Tailscale.");
        var stdout = process.StandardOutput.ReadToEndAsync();
        var stderr = process.StandardError.ReadToEndAsync();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        try { await process.WaitForExitAsync(timeout.Token); }
        catch (OperationCanceledException) { try { process.Kill(entireProcessTree: true); } catch (InvalidOperationException) { } return null; }
        string text = await stdout; await stderr;
        return process.ExitCode == 0 && text.Length < 1024 * 1024 ? text : null;
    }

    // Foreground Funnel owns only this child session; never reset or turn off a
    // Tailscale configuration created by another application.
    private async Task StartFamilyTunnel()
    {
        if (familyTunnel != null && !familyTunnel.HasExited) { Write("Процесс Tailscale уже запущен, но готовность туннеля не подтверждена. Нажмите «Статус туннеля»."); return; }
        string exe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Tailscale", "tailscale.exe");
        if (!File.Exists(exe)) { Write("Сначала установите Tailscale и войдите в аккаунт."); return; }
        using var config = JsonDocument.Parse(await File.ReadAllTextAsync(Path.Combine(root, "apps", "web", "family-backend.json")));
        string? expected = config.RootElement.GetProperty("apiOrigin").GetString();
        string? status = await ReadTailscaleStatus(exe, "status", "--json", "--peers=false");
        if (!TailscaleDiscovery.IsValidOrigin(expected) || status == null || TailscaleDiscovery.OriginFromStatus(status) != expected)
        { Write("Адрес Tailscale на этом ПК не совпадает с адресом Pages или Tailscale не запущен. Туннель не включён."); return; }
        string? serve = await ReadTailscaleStatus(exe, "serve", "status", "--json");
        if (serve == null || !TailscaleDiscovery.IsEmptyServeConfig(serve))
        { Write("Не удалось подтвердить, что Tailscale Serve свободен, либо найдены существующие настройки. Они не изменены; туннель Vision не включён."); return; }
        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        using var request = new HttpRequestMessage(HttpMethod.Options, "http://127.0.0.1:4402/api/v2/auth/login");
        request.Headers.TryAddWithoutValidation("Origin", "https://visiontripin.github.io");
        request.Headers.TryAddWithoutValidation("Access-Control-Request-Method", "POST");
        request.Headers.TryAddWithoutValidation("Access-Control-Request-Headers", "content-type");
        bool publicCreators = false;
        try
        {
            using var response = await client.SendAsync(request);
            using var upload = await client.GetAsync("http://127.0.0.1:4402/api/v2/uploads");
            bool originAllowed = response.Headers.TryGetValues("Access-Control-Allow-Origin", out var values) && values.SingleOrDefault() == "https://visiontripin.github.io";
            if ((int)response.StatusCode != 204 || !originAllowed || ((int)upload.StatusCode != 404 && (int)upload.StatusCode != 405))
            { Write("Локальный шлюз не прошёл проверку. Сначала обновите пакет и запустите подготовку Pages."); return; }
            publicCreators = (int)upload.StatusCode == 405;
        }
        catch (HttpRequestException) { Write("Локальный шлюз недоступен. Сначала запустите подготовку Pages."); return; }
        catch (TaskCanceledException) { Write("Локальный шлюз не ответил. Туннель не включён."); return; }
        var confirm = MessageBox.Show(this,
            "ВНИМАНИЕ: Tailscale Funnel откроет шлюз Vision для всего интернета. Сервис экспериментальный и не прошёл независимую проверку безопасности. " +
            (publicCreators ? "Открыты регистрация и загрузка файлов всеми пользователями: возможны вредоносные файлы и заполнение диска. " : "Регистрация только по коду, загрузка и управление доступны только на этом ПК. ") +
            "Не открывайте порты роутера. " +
            "Чтобы отключить туннель, нажмите «Выключить доступ извне» или закройте это окно. Продолжить?",
            "Публичный HTTPS — частная альфа", MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
        if (confirm != DialogResult.Yes) return;
        // Recheck after the dialog, since another application could have
        // configured Tailscale while the owner was deciding.
        string? recheckedServe = await ReadTailscaleStatus(exe, "serve", "status", "--json");
        string? recheckedStatus = await ReadTailscaleStatus(exe, "status", "--json", "--peers=false");
        if (recheckedServe == null || !TailscaleDiscovery.IsEmptyServeConfig(recheckedServe) ||
            recheckedStatus == null || TailscaleDiscovery.OriginFromStatus(recheckedStatus) != expected)
        { Write("Настройки Tailscale изменились во время подтверждения. Туннель не включён."); return; }
        var info = new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
        info.ArgumentList.Add("funnel"); info.ArgumentList.Add("--https=443"); info.ArgumentList.Add("http://127.0.0.1:4402");
        lock (approvalLock) approvalUrl = null;
        var process = new Process { StartInfo = info };
        process.OutputDataReceived += (_, e) => CaptureTunnelNotice(e.Data);
        process.ErrorDataReceived += (_, e) => CaptureTunnelNotice(e.Data);
        if (!process.Start()) { process.Dispose(); throw new InvalidOperationException("Не удалось запустить туннель."); }
        familyTunnel = process;
        // Only a validated approval link is retained temporarily; raw output is discarded.
        process.BeginOutputReadLine(); process.BeginErrorReadLine();
        await Task.Delay(2500);
        if (process.HasExited)
        {
            Audit("family_tunnel_start_failed", process.ExitCode);
            Write("Tailscale не запустил туннель. Проверьте вход, разрешение Funnel и HTTPS в настройках Tailscale, затем повторите.");
            process.Dispose(); familyTunnel = null; return;
        }
        Audit("family_tunnel_started");
        Write("Процесс туннеля запущен. Оставьте это окно открытым; доступность извне ещё не подтверждена. Нажмите «Проверить HTTPS».");
    }
    private bool StopFamilyTunnel()
    {
        var process = familyTunnel;
        if (process == null) return true;
        try
        {
            if (!process.HasExited) { process.Kill(entireProcessTree: true); if (!process.WaitForExit(5000)) { Write("Туннель не завершился. Проверьте Tailscale и повторите остановку."); return false; } }
            Write("Процесс туннеля остановлен. Проверьте статус Tailscale и внешнюю доступность: закрытие канала не проверено автоматически.");
            Audit("family_tunnel_stopped");
            process.Dispose(); familyTunnel = null;
            lock (approvalLock) approvalUrl = null;
            return true;
        }
        catch (InvalidOperationException) { Write("Не удалось подтвердить остановку туннеля. Проверьте Tailscale."); return false; }
        catch (System.ComponentModel.Win32Exception) { Write("Не удалось остановить туннель. Проверьте статус в Tailscale."); return false; }
    }
    private void CaptureTunnelNotice(string? line)
    {
        if (String.IsNullOrEmpty(line) || line.Length > 4096) return;
        foreach (Match match in Regex.Matches(line, @"https://[^\s<>""']+", RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100)))
        {
            string? url = TailscaleDiscovery.SafeApprovalUrl(match.Value.TrimEnd('.', ',', ')', ';'));
            if (url == null) continue;
            bool isNew;
            lock (approvalLock) { isNew = approvalUrl != url; approvalUrl = url; }
            if (isNew) Write("Tailscale может требовать подтверждение в браузере. Нажмите «Подтверждение Tailscale». Ссылку никому не отправляйте.");
        }
    }
    private void OpenTunnelApproval()
    {
        string? url;
        lock (approvalLock) url = TailscaleDiscovery.SafeApprovalUrl(approvalUrl);
        if (url == null) { Write("Ссылка подтверждения от Tailscale пока не получена. Нажмите «Статус туннеля»."); return; }
        var confirm = MessageBox.Show(this, "Откроется официальный сайт Tailscale для подтверждения. Никому не отправляйте ссылку или коды. Продолжить?", "Подтверждение Tailscale", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
        if (confirm == DialogResult.Yes) { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); Audit("tailscale_approval_opened"); }
    }
    private async Task CheckTunnelStatus()
    {
        string exe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Tailscale", "tailscale.exe");
        if (!File.Exists(exe)) { Write("Tailscale не найден."); return; }
        using var config = JsonDocument.Parse(await File.ReadAllTextAsync(Path.Combine(root, "apps", "web", "family-backend.json")));
        string? origin = config.RootElement.GetProperty("apiOrigin").GetString();
        string? serve = await ReadTailscaleStatus(exe, "serve", "status", "--json");
        if (serve == null) { Write("Не удалось получить статус Tailscale. Проверьте, запущено ли приложение."); return; }
        if (TailscaleDiscovery.HasExpectedFunnel(serve, origin))
            Write("Tailscale сообщает, что маршрут Funnel настроен. Это ещё не проверка внешнего HTTPS или Pages.");
        else
        {
            bool hasApproval; lock (approvalLock) hasApproval = approvalUrl != null;
            Write(hasApproval ? "Маршрут ещё не подтверждён. Нажмите «Подтверждение Tailscale» и завершите действие в браузере." : "Маршрут Funnel ещё не обнаружен. Проверьте права Funnel/HTTPS в Tailscale или дождитесь завершения настройки.");
        }
        Audit("family_tunnel_status_checked");
    }
    private async Task CheckFamilyHttps()
    {
        try
        {
            string configPath = Path.Combine(root, "apps", "web", "family-backend.json");
            if (!File.Exists(configPath)) { Write("Нет настроек адреса Pages. Распакуйте архив полностью."); return; }
            using var config = JsonDocument.Parse(await File.ReadAllTextAsync(configPath));
            string? origin = config.RootElement.GetProperty("apiOrigin").GetString();
            if (!TailscaleDiscovery.IsValidOrigin(origin)) { Write("Адрес HTTPS в пакете не прошёл проверку. Никаких запросов не отправлено."); return; }
            using var handler = new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false };
            using var client = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(12) };
            using var request = new HttpRequestMessage(HttpMethod.Options, origin + "/api/v2/auth/login");
            request.Headers.TryAddWithoutValidation("Origin", "https://visiontripin.github.io");
            request.Headers.TryAddWithoutValidation("Access-Control-Request-Method", "POST");
            request.Headers.TryAddWithoutValidation("Access-Control-Request-Headers", "content-type");
            using var response = await client.SendAsync(request);
            bool originAllowed = response.Headers.TryGetValues("Access-Control-Allow-Origin", out var values) && values.SingleOrDefault() == "https://visiontripin.github.io";
            bool methodsAllowed = response.Headers.TryGetValues("Access-Control-Allow-Methods", out var methods) && methods.SelectMany(v => v.Split(',')).Any(v => v.Trim().Equals("POST", StringComparison.OrdinalIgnoreCase));
            bool headersAllowed = response.Headers.TryGetValues("Access-Control-Allow-Headers", out var headers) && headers.SelectMany(v => v.Split(',')).Any(v => v.Trim().Equals("content-type", StringComparison.OrdinalIgnoreCase));
            bool credentials = response.Headers.TryGetValues("Access-Control-Allow-Credentials", out var credentialValues) && credentialValues.Any(v => v.Equals("true", StringComparison.OrdinalIgnoreCase));
            bool ok = (int)response.StatusCode == 204 && originAllowed && methodsAllowed && headersAllowed && !credentials;
            Audit("pages_https_check", (int)response.StatusCode);
            Write(ok
                ? "HTTPS и CORS отвечают с этого ПК. Это не доказывает доступ извне: отдельно проверьте с iPhone через мобильную сеть."
                : $"HTTPS ответил HTTP {(int)response.StatusCode}, но проверка для Pages не прошла. Сайт ещё не подключён.");
        }
        catch (HttpRequestException error)
        {
            Audit("pages_https_unavailable");
            string reason = error.HttpRequestError switch
            {
                HttpRequestError.NameResolutionError => "Не удалось найти HTTPS-адрес.",
                HttpRequestError.ConnectionError => "Соединение с HTTPS-сервером не установлено.",
                HttpRequestError.SecureConnectionError => "Не удалось проверить защищённое соединение или сертификат.",
                _ => "HTTPS-проверка не завершилась."
            };
            Write(reason + " Нажмите «Статус туннеля»: запущенный процесс не всегда означает готовый туннель.");
        }
        catch (TaskCanceledException) { Audit("pages_https_timeout"); Write("HTTPS не ответил за 12 секунд. Проверьте, включён ли сервер; внешний туннель может быть не настроен."); }
        catch (JsonException) { Write("Настройки адреса Pages повреждены. Распакуйте архив полностью."); }
        catch (KeyNotFoundException) { Write("В настройках нет адреса Pages. Распакуйте архив полностью."); }
        catch (InvalidOperationException) { Write("Настройки адреса Pages повреждены. Распакуйте архив полностью."); }
    }
    private async Task CheckPagesGateway()
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
            using var request = new HttpRequestMessage(HttpMethod.Options, "http://127.0.0.1:4402/api/v2/auth/login");
            request.Headers.TryAddWithoutValidation("Origin", "https://visiontripin.github.io");
            request.Headers.TryAddWithoutValidation("Access-Control-Request-Method", "POST");
            request.Headers.TryAddWithoutValidation("Access-Control-Request-Headers", "content-type");
            using var response = await client.SendAsync(request);
            bool allowOrigin = response.Headers.TryGetValues("Access-Control-Allow-Origin", out var values) && values.SingleOrDefault() == "https://visiontripin.github.io";
            bool ok = response.IsSuccessStatusCode && allowOrigin;
            Audit("pages_gateway_check", (int)response.StatusCode);
            Write(ok
                ? "Локальный шлюз Pages отвечает на проверку с указанным сайтом. Это не проверка HTTPS или внешней доступности."
                : "Шлюз Pages не прошёл проверку. Запустите подготовку Pages и проверьте журнал.");
        }
        catch (HttpRequestException) { Write("Локальный шлюз Pages недоступен. Сначала нажмите «Подготовить подключение Pages»."); }
        catch (TaskCanceledException) { Write("Шлюз Pages не ответил за 5 секунд."); }
    }
    private async Task CheckHealth()
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
            using var response = await client.GetAsync("http://127.0.0.1:4400/api/v2/health");
            var text = await response.Content.ReadAsStringAsync();
            Audit("health_http", (int)response.StatusCode);
            Write($"Проверка API: HTTP {(int)response.StatusCode} {text}");
        }
        catch (HttpRequestException error) { Write("API недоступен: " + error.Message); }
        catch (TaskCanceledException) { Write("API не ответил за 5 секунд."); }
    }
}
