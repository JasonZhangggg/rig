// The network fixes under the connection check's chain: the native op `netFix` (NetFixOp in packages/core/src/netFix.ts).
//
// The op names one of four actions, the connection by Windows' name for it and, for dns, a resolver from Rig's own list.
// This code does the rest through Windows' own network interfaces, never a script:
//   renew           Win32_NetworkAdapterConfiguration.RenewDHCPLease, what ipconfig /renew does. Nothing to undo.
//   flushDns        DnsFlushResolverCache, what ipconfig /flushdns does. Nothing to undo: Windows saves lookups again.
//   dns             Win32_NetworkAdapterConfiguration.SetDNSServerSearchOrder with the resolver's two servers, or with
//                   none to go back to the router's. Apply keeps the servers it used before and Undo puts them back.
//   restartAdapter  Win32_NetworkAdapter.Disable then Enable, what Restart-NetAdapter does. Enable always runs.
// Windows allows these only with admin rights, so the op runs in the helper after Windows' permission prompt, like
// driveCare: Rig's own code calling Windows, nothing loaded. The connection's name is only ever compared in this code,
// never put in a query; the queries hold the adapter's GUID as Windows gives it.

using System.Globalization;
using System.Management;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rig.Helper;

sealed class NetFixStep : INativeStep
{
    public const string OpName = "netFix";
    public const string NoUndo = "There's nothing to undo: Windows sets this up again by itself.";

    /// Each action's tier and why, the same as netFixRule in packages/core/src/netFix.ts.
    static readonly Dictionary<string, (int Tier, string Why)> Actions = new()
    {
        ["renew"] = (2, "Nothing to undo: the router hands out an address again, as it does every day."),
        ["flushDns"] = (1, "Changes nothing that stays: Windows saves the lookups again as you browse."),
        ["dns"] = (2, "Rig notes the DNS servers it uses now and puts exactly those back on undo."),
        ["restartAdapter"] = (2, "Nothing to undo: the adapter comes back on by itself. The connection drops for a few seconds."),
    };

    /// Rig's public resolvers, the same as RESOLVERS in netFix.ts. "auto" is the router's.
    public static readonly Dictionary<string, string[]> Resolvers = new()
    {
        ["cloudflare"] = ["1.1.1.1", "1.0.0.1"],
        ["google"] = ["8.8.8.8", "8.8.4.4"],
        ["quad9"] = ["9.9.9.9", "149.112.112.112"],
        ["auto"] = [],
    };

    static readonly Regex AdapterName = new(@"^[\p{L}\p{N} ._()#\-]{1,64}\z");

    public string Name => OpName;
    public bool Admin => true;

    static string Text(JsonObject op, string key) => op[key] is JsonValue v && v.TryGetValue(out string? s) ? s : "";

    public NativeCheck Check(JsonObject op)
    {
        string action = Text(op, "action");
        if (!Actions.TryGetValue(action, out var a)) throw new RigException("action must be renew, flushDns, dns or restartAdapter.");
        var kept = new JsonObject { ["name"] = OpName, ["action"] = action };
        if (action != "flushDns")
        {
            string adapter = Text(op, "adapter").Trim();
            if (!AdapterName.IsMatch(adapter)) throw new RigException("adapter must be the connection's name as Windows shows it, like Wi-Fi or Ethernet 2.");
            kept["adapter"] = adapter;
            if (action == "dns")
            {
                string dns = Text(op, "dns");
                if (!Resolvers.ContainsKey(dns)) throw new RigException("dns must be cloudflare, google, quad9 or auto.");
                kept["dns"] = dns;
            }
        }
        return new NativeCheck(kept, a.Tier, [a.Why], []);
    }

    // ----- The connection -----

    /// The connection with this name, as Windows lists it now.
    static NetworkInterface Find(string adapter) =>
        NetworkInterface.GetAllNetworkInterfaces().FirstOrDefault(n => string.Equals(n.Name, adapter, StringComparison.OrdinalIgnoreCase))
        ?? throw new RigException($"Windows doesn't show a connection named {adapter} now. Check again, then try once more.");

    /// The adapter's GUID as WMI writes it, from Windows' own id for it.
    static string Guid(NetworkInterface ni) =>
        System.Guid.TryParse(ni.Id, out var g) ? g.ToString("B").ToUpperInvariant() : throw new RigException($"Windows gave {ni.Name} an id Rig can't read.");

    static ManagementObject One(string wql, string adapter)
    {
        List<ManagementObject> all;
        try { all = Wmi.Query(@"root\cimv2", wql); }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException)
        {
            throw new RigException($"Windows' network settings didn't answer, so Rig can't change {adapter}. ({e.Message.TrimEnd('.')})");
        }
        foreach (var extra in all.Skip(1)) extra.Dispose();
        return all.FirstOrDefault() ?? throw new RigException($"Windows doesn't list the settings of {adapter}.");
    }

    static ManagementObject Config(NetworkInterface ni) => One($"SELECT * FROM Win32_NetworkAdapterConfiguration WHERE SettingID = '{Guid(ni)}'", ni.Name);
    static ManagementObject Adapter(NetworkInterface ni) => One($"SELECT * FROM Win32_NetworkAdapter WHERE GUID = '{Guid(ni)}'", ni.Name);

    /// Runs a WMI method with a time limit, and turns its answer into plain words when it failed.
    static void Call(ManagementObject o, string method, Action<ManagementBaseObject>? fill, string what, TimeSpan limit)
    {
        var call = Task.Run(() =>
        {
            using var args = o.GetMethodParameters(method);
            fill?.Invoke(args);
            using var done = o.InvokeMethod(method, args, null);
            return done?["ReturnValue"] is object v ? Convert.ToUInt32(v, CultureInfo.InvariantCulture) : 999u;
        });
        if (Task.WaitAny([call], limit) < 0) throw new RigException($"Windows didn't finish {what} in {(int)limit.TotalSeconds} seconds, so Rig stopped waiting.");
        uint code;
        try { code = call.GetAwaiter().GetResult(); }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException) { throw new RigException($"Windows refused {what}: {e.Message.TrimEnd('.')}."); }
        if (Failed(code, what) is string why) throw new RigException(why);
    }

    /// The network interfaces' answers as plain words, or null when it worked (1 means it worked and wants a restart).
    internal static string? Failed(uint code, string what) => code switch
    {
        0 or 1 => null,
        5 => $"Windows said Rig isn't allowed to finish {what}.",
        66 or 70 or 71 => "Windows said the DNS server addresses aren't valid.",
        82 or 83 => "The router didn't answer when Windows asked it for an address. Restart the router, then try again.",
        84 => "This connection isn't on right now, so Windows can't do this.",
        _ => $"Windows stopped {what} with code {code}.",
    };

    // ----- What it reads -----

    static string AddressLine(NetworkInterface ni)
    {
        var v4 = ni.GetIPProperties().UnicastAddresses.Select(a => a.Address).Where(a => a.AddressFamily == AddressFamily.InterNetwork).Select(a => a.ToString()).ToList();
        string? real = v4.FirstOrDefault(a => !a.StartsWith("169.254.", StringComparison.Ordinal));
        if (real != null) return $"{ni.Name}: address {real}";
        return v4.Count > 0 ? $"{ni.Name}: self-assigned address {v4[0]}" : $"{ni.Name}: no address";
    }

    static (List<string> Servers, bool ByHand) Dns(NetworkInterface ni)
    {
        var servers = ni.GetIPProperties().DnsAddresses.Where(a => a.AddressFamily == AddressFamily.InterNetwork).Select(a => a.ToString()).ToList();
        return (servers, NetworkCheck.DnsByHand(ni.Id) == true);
    }

    static string DnsLine(string name, List<string> servers, bool byHand) =>
        $"{name}: DNS {(servers.Count == 0 ? "none" : string.Join(", ", servers))} ({(byHand ? "set by hand" : "from the router")})";

    public string Preview(JsonObject op)
    {
        string action = Text(op, "action");
        if (action == "flushDns") return "Windows' saved lookups";
        var ni = Find(Text(op, "adapter"));
        switch (action)
        {
            case "renew": return AddressLine(ni);
            case "dns": { var (s, hand) = Dns(ni); return DnsLine(ni.Name, s, hand); }
            case "restartAdapter": return $"{ni.Name}: {(ni.OperationalStatus == OperationalStatus.Up ? "connected" : "not connected")}";
            default: throw new RigException("action must be renew, flushDns, dns or restartAdapter.");
        }
    }

    [DllImport("dnsapi.dll", EntryPoint = "DnsFlushResolverCache")] static extern bool DnsFlushResolverCache();

    public JsonObject Apply(JsonObject op)
    {
        string action = Text(op, "action");
        if (action == "flushDns")
        {
            if (!DnsFlushResolverCache()) throw new RigException("Windows didn't clear its saved lookups. Try again in a moment.");
            return [];
        }
        var ni = Find(Text(op, "adapter"));
        switch (action)
        {
            case "renew":
            {
                using var c = Config(ni);
                if (c["DHCPEnabled"] is bool dhcp && !dhcp) throw new RigException($"{ni.Name}'s address is typed in by hand, so there's no router address to renew. Nothing changed.");
                Call(c, "RenewDHCPLease", null, "asking the router for an address", TimeSpan.FromSeconds(75));
                return [];
            }
            case "dns":
            {
                var (before, byHand) = Dns(ni);
                var to = Resolvers[Text(op, "dns")];
                using var c = Config(ni);
                Call(c, "SetDNSServerSearchOrder", a => a["DNSServerSearchOrder"] = to.Length == 0 ? null : to, "changing the DNS servers", TimeSpan.FromSeconds(30));
                return new JsonObject { ["servers"] = new JsonArray(before.Select(x => (JsonNode)x).ToArray()), ["byHand"] = byHand };
            }
            case "restartAdapter":
            {
                using var a = Adapter(ni);
                try { Call(a, "Disable", null, "turning the adapter off", TimeSpan.FromSeconds(30)); }
                finally { Call(a, "Enable", null, "turning the adapter back on", TimeSpan.FromSeconds(30)); }
                return [];
            }
            default: throw new RigException("action must be renew, flushDns, dns or restartAdapter.");
        }
    }

    public string? Verify(JsonObject op)
    {
        string action = Text(op, "action");
        if (action == "flushDns") return null;
        string adapter = Text(op, "adapter");
        switch (action)
        {
            case "renew":
            {
                var line = AddressLine(Find(adapter));
                return line.Contains(": address ", StringComparison.Ordinal) ? null : "Still no address from the router. Restart the router, then check again.";
            }
            case "dns":
            {
                var (now, byHand) = Dns(Find(adapter));
                var want = Resolvers[Text(op, "dns")];
                bool holds = want.Length == 0 ? !byHand : now.Count > 0 && now[0] == want[0];
                return holds ? null : $"Windows still asks {(now.Count == 0 ? "no DNS server" : string.Join(", ", now))}.";
            }
            case "restartAdapter":
            {
                // Wi-Fi takes a few seconds to join the network again after the adapter comes back.
                for (int i = 0; i < 20; i++)
                {
                    var ni = NetworkInterface.GetAllNetworkInterfaces().FirstOrDefault(n => string.Equals(n.Name, adapter, StringComparison.OrdinalIgnoreCase));
                    if (ni?.OperationalStatus == OperationalStatus.Up) return null;
                    Thread.Sleep(1000);
                }
                return "The adapter is back on but hasn't connected yet. Windows keeps trying by itself.";
            }
            default: return null;
        }
    }

    public void Undo(JsonObject op, JsonObject back)
    {
        if (Text(op, "action") != "dns") throw new RigException(NoUndo);
        var ni = Find(Text(op, "adapter"));
        bool byHand = back["byHand"] is JsonValue v && v.TryGetValue(out bool b) && b;
        var servers = (back["servers"] as JsonArray ?? []).Select(n => n?.ToString() ?? "").Where(x => IPAddress.TryParse(x, out var ip) && ip.AddressFamily == AddressFamily.InterNetwork).ToArray();
        using var c = Config(ni);
        Call(c, "SetDNSServerSearchOrder", a => a["DNSServerSearchOrder"] = byHand && servers.Length > 0 ? servers : null, "putting the DNS servers back", TimeSpan.FromSeconds(30));
    }

    /// For --selftest: the check keeps only the action, the name and a resolver from the list and refuses anything else,
    /// the tiers match netFix.ts, the words for Windows' answers read right, and this PC's connection previews without error.
    public static IEnumerable<string> SelfChecks()
    {
        var problems = new List<string>();
        var step = new NetFixStep();
        try
        {
            var kept = step.Check(new JsonObject { ["name"] = OpName, ["action"] = "dns", ["adapter"] = " Wi-Fi ", ["dns"] = "cloudflare", ["servers"] = new JsonArray("6.6.6.6") });
            if (kept.Op.Count != 4 || kept.Op["servers"] != null || Text(kept.Op, "adapter") != "Wi-Fi" || kept.Tier != 2 || kept.Touches.Count != 0) problems.Add("netFix's check kept more than the action, name and resolver, or dns isn't tier 2");
            if (step.Check(new JsonObject { ["name"] = OpName, ["action"] = "flushDns", ["adapter"] = "x'y" }) is not { Tier: 1 } flush || flush.Op.Count != 2) problems.Add("netFix's flushDns isn't tier 1 with nothing but its action");
            foreach (var (action, adapter, dns) in new[] { ("release", "Wi-Fi", ""), ("renew", "Wi-Fi' OR 1=1", ""), ("renew", "", ""), ("dns", "Wi-Fi", "6.6.6.6"), ("restartAdapter", new string('x', 65), "") })
            {
                try { step.Check(new JsonObject { ["name"] = OpName, ["action"] = action, ["adapter"] = adapter, ["dns"] = dns }); problems.Add($"netFix took action '{action}', adapter '{adapter}', dns '{dns}'"); }
                catch (RigException) { }
            }
            try { step.Undo(new JsonObject { ["name"] = OpName, ["action"] = "renew", ["adapter"] = "Wi-Fi" }, []); problems.Add("netFix's renew undo didn't refuse"); } catch (RigException) { }
            if (Failed(0, "x") != null || Failed(82, "x") is not string router || !router.Contains("router didn't answer")) problems.Add("netFix's words for Windows' answers are wrong");
            if (step.Preview(new JsonObject { ["name"] = OpName, ["action"] = "flushDns" }) != "Windows' saved lookups") problems.Add("netFix's flushDns preview changed");
            var up = NetworkInterface.GetAllNetworkInterfaces().FirstOrDefault(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType is NetworkInterfaceType.Ethernet or NetworkInterfaceType.Wireless80211);
            if (up != null && AdapterName.IsMatch(up.Name))
            {
                string dnsLine = step.Preview(new JsonObject { ["name"] = OpName, ["action"] = "dns", ["adapter"] = up.Name, ["dns"] = "cloudflare" });
                if (!Regex.IsMatch(dnsLine, $@"^{Regex.Escape(up.Name)}: DNS (none|[0-9., ]+) \((set by hand|from the router)\)\z")) problems.Add($"netFix read the DNS servers as \"{dnsLine}\"");
                string addr = step.Preview(new JsonObject { ["name"] = OpName, ["action"] = "renew", ["adapter"] = up.Name });
                if (!Regex.IsMatch(addr, $@"^{Regex.Escape(up.Name)}: (address|self-assigned address) [0-9.]+\z|^{Regex.Escape(up.Name)}: no address\z")) problems.Add($"netFix read the address as \"{addr}\"");
                using var c = Config(up);
                if (c["SettingID"]?.ToString()?.Equals(Guid(up), StringComparison.OrdinalIgnoreCase) != true) problems.Add("netFix found another adapter's settings");
            }
            try { step.Preview(new JsonObject { ["name"] = OpName, ["action"] = "renew", ["adapter"] = "No Such Connection 9" }); problems.Add("netFix previewed a connection that isn't there"); }
            catch (RigException e) { if (!e.Message.StartsWith("Windows doesn't show a connection named", StringComparison.Ordinal)) problems.Add($"netFix's missing connection said: {e.Message}"); }
        }
        catch (Exception e) { problems.Add($"netFix self-test hit a problem: {e.Message}"); }
        return problems;
    }
}
