import type { KubekFrontendModule } from "@kubekpanel/extension-sdk";

/**
 * Sentinel frontend
 *
 * Components read React/ui/icons/http/query/hooks from window.Kubek (typed by the SDK). Nothing is
 * imported at module scope, so the bundle has no bare imports and shares the panel's singletons.
 * http paths are relative to /api, e.g. ext/com.kubek.sentinel/status
 */

const EXT = "com.kubek.sentinel";
const api = (p: string) => `ext/${EXT}/${p}`;

interface ServerRow {
  id: string;
  name: string;
  status: string;
  starts: number;
  crashes: number;
  players: number;
}
interface StatusResponse {
  enabled: boolean;
  totals: { starts: number; crashes: number; players: number };
  servers: ServerRow[];
}

/** Sidebar full-page view - stats dashboard + operator actions */
function Panel() {
  const { React, ui, icons, http, query, hooks } = window.Kubek!;
  const { t } = hooks.useTranslation();
  const qc = query.useQueryClient();
  const e = React.createElement;

  const status = query.useQuery<StatusResponse>({
    queryKey: [EXT, "status"],
    queryFn: () => http.get<StatusResponse>(api("status")),
    refetchInterval: 5000,
  });

  // Announce to one server (servers:control on the backend)
  const announce = query.useMutation({
    mutationFn: (id: string) =>
      http.post(api(`servers/${id}/announce`), {
        message: "Sentinel is watching 👀",
      }),
  });

  // Broadcast a command to every running server (backend wraps it in a progress task)
  const [command, setCommand] = React.useState("");
  const broadcast = query.useMutation({
    mutationFn: () => http.post(api("broadcast"), { command }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [EXT, "status"] }),
  });

  const totals = status.data?.totals;

  return e(
    "div",
    { className: "flex flex-col gap-4" },
    e(
      "div",
      { className: "flex items-center gap-2 text-lg font-semibold" },
      e(icons.ShieldCheck, { className: "size-5 text-primary" }),
      t("ext.sentinel.title"),
      status.data && !status.data.enabled
        ? e(ui.Badge, { variant: "secondary" }, t("ext.sentinel.disabled"))
        : null,
    ),
    e(
      "div",
      { className: "grid grid-cols-3 gap-3" },
      statCard(
        e,
        ui,
        icons.Power,
        t("ext.sentinel.stat.starts"),
        totals?.starts ?? 0,
      ),
      statCard(
        e,
        ui,
        icons.TriangleAlert,
        t("ext.sentinel.stat.crashes"),
        totals?.crashes ?? 0,
      ),
      statCard(
        e,
        ui,
        icons.Users,
        t("ext.sentinel.stat.players"),
        totals?.players ?? 0,
      ),
    ),
    // Broadcast box
    e(
      "div",
      { className: "flex gap-2" },
      e(ui.Input, {
        placeholder: t("ext.sentinel.broadcast.placeholder"),
        value: command,
        onChange: (ev: { target: { value: string } }) =>
          setCommand(ev.target.value),
      }),
      e(
        ui.Button,
        {
          disabled: !command || broadcast.isPending,
          onClick: () => broadcast.mutate(),
        },
        e(icons.Megaphone, { className: "size-3.5" }),
        t("ext.sentinel.action.broadcast"),
      ),
    ),
    // Per-server rows
    e(
      "div",
      { className: "flex flex-col gap-2" },
      (status.data?.servers ?? []).map((s) =>
        e(
          ui.Card,
          { key: s.id },
          e(
            ui.CardContent,
            { className: "flex items-center justify-between gap-3 py-3" },
            e(
              "div",
              { className: "flex flex-col" },
              e("span", { className: "font-medium" }, s.name),
              e(
                "span",
                { className: "text-xs text-muted-foreground" },
                `${t("ext.sentinel.stat.crashes")}: ${s.crashes} · ${t("ext.sentinel.stat.players")}: ${s.players}`,
              ),
            ),
            e(
              "div",
              { className: "flex items-center gap-2" },
              e(
                ui.Badge,
                { variant: s.status === "running" ? "default" : "secondary" },
                s.status,
              ),
              e(
                ui.Button,
                {
                  size: "sm",
                  variant: "secondary",
                  disabled: s.status !== "running" || announce.isPending,
                  onClick: () => announce.mutate(s.id),
                },
                e(icons.Megaphone, { className: "size-3.5" }),
                t("ext.sentinel.action.announce"),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

/**
 * Settings form - shows up as a tab in the panel's Settings page (settingsPanels contribution),
 * no separate page needed. Reads/writes /config; the webhook secret is write-only
 */
function SettingsForm() {
  const { React, ui, http, query } = window.Kubek!;
  const { t } = window.Kubek!.hooks.useTranslation();
  const qc = query.useQueryClient();
  const e = React.createElement;

  const cfg = query.useQuery<{ webhookConfigured: boolean }>({
    queryKey: [EXT, "config"],
    queryFn: () => http.get(api("config")),
  });

  const [webhook, setWebhook] = React.useState("");
  const save = query.useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      http.post(api("config"), body),
    onSuccess: () => qc.invalidateQueries({ queryKey: [EXT, "config"] }),
  });
  const test = query.useMutation({
    mutationFn: () => http.post(api("test-webhook")),
  });

  return e(
    ui.Card,
    null,
    e(ui.CardHeader, null, e(ui.CardTitle, null, t("ext.sentinel.settings"))),
    e(
      ui.CardContent,
      { className: "flex flex-col gap-3" },
      e(ui.Label, null, t("ext.sentinel.cfg.webhookUrl")),
      e(ui.Input, {
        type: "password",
        placeholder: cfg.data?.webhookConfigured
          ? "••••••••"
          : "https://discord.com/api/webhooks/...",
        value: webhook,
        onChange: (ev: { target: { value: string } }) =>
          setWebhook(ev.target.value),
      }),
      e(
        "div",
        { className: "flex gap-2" },
        e(
          ui.Button,
          {
            size: "sm",
            disabled: !webhook || save.isPending,
            onClick: () => save.mutate({ webhookUrl: webhook }),
          },
          t("ext.sentinel.action.save"),
        ),
        e(
          ui.Button,
          {
            size: "sm",
            variant: "secondary",
            disabled: !cfg.data?.webhookConfigured || test.isPending,
            onClick: () => test.mutate(),
          },
          t("ext.sentinel.action.test"),
        ),
      ),
    ),
  );
}

/** Compact strip for the dashboard.header slot */
function DashboardHeader() {
  const { React, ui, icons, http, query } = window.Kubek!;
  const e = React.createElement;
  const status = query.useQuery<StatusResponse>({
    queryKey: [EXT, "status"],
    queryFn: () => http.get<StatusResponse>(api("status")),
    refetchInterval: 10000,
  });
  if (!status.data) return null;
  return e(
    "div",
    {
      className:
        "flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm",
    },
    e(icons.ShieldCheck, { className: "size-4 text-primary" }),
    e(
      ui.Badge,
      { variant: "secondary" },
      `${status.data.totals.players} online`,
    ),
    e(
      ui.Badge,
      { variant: status.data.totals.crashes ? "destructive" : "secondary" },
      `${status.data.totals.crashes} crashes`,
    ),
  );
}

/** Button for the server.console.actions slot - context is { serverId } */
function ConsoleActions(props: { context?: { serverId?: string } }) {
  const { React, ui, icons, http, query } = window.Kubek!;
  const e = React.createElement;
  const serverId = props.context?.serverId;
  const announce = query.useMutation({
    mutationFn: () =>
      http.post(api(`servers/${serverId}/announce`), {
        message: "Sentinel is watching 👀",
      }),
  });
  if (!serverId) return null;
  return e(
    ui.Button,
    {
      type: "button",
      size: "sm",
      variant: "secondary",
      disabled: announce.isPending,
      onClick: () => announce.mutate(),
    },
    e(icons.Megaphone, { className: "size-3.5" }),
    "Sentinel announce",
  );
}

/** Link for the settings.footer slot - opens the Sentinel dashboard */
function SettingsFooter() {
  const { React, ui, navigate } = window.Kubek!;
  const { t } = window.Kubek!.hooks.useTranslation();
  // Static export carries the extension route in a ?view= param (see the host /ext page)
  return React.createElement(
    ui.Button,
    {
      variant: "link",
      size: "sm",
      onClick: () => navigate(`/ext?view=${EXT}/Panel`),
    },
    t("ext.sentinel.title"),
  );
}

/**
 * Dashboard grid widget (dashboardWidgets contribution). The panel wraps it in the draggable widget
 * card and supplies the title, so this renders just the body. Add/drag/resize works like a native one
 */
function DashboardWidget() {
  const { React, icons, http, query } = window.Kubek!;
  const { t } = window.Kubek!.hooks.useTranslation();
  const e = React.createElement;
  const status = query.useQuery<StatusResponse>({
    queryKey: [EXT, "status"],
    queryFn: () => http.get<StatusResponse>(api("status")),
    refetchInterval: 5000,
  });
  const totals = status.data?.totals;
  const rows = [
    {
      Icon: icons.Server,
      label: t("ext.sentinel.stat.servers"),
      value: status.data?.servers.length ?? 0,
    },
    {
      Icon: icons.Users,
      label: t("ext.sentinel.stat.players"),
      value: totals?.players ?? 0,
    },
    {
      Icon: icons.TriangleAlert,
      label: t("ext.sentinel.stat.crashes"),
      value: totals?.crashes ?? 0,
    },
  ];
  return e(
    "div",
    { className: "flex h-full flex-col justify-center gap-3" },
    rows.map(({ Icon, label, value }) =>
      e(
        "div",
        { key: label, className: "flex items-center gap-3" },
        e(Icon, { className: "size-5 text-muted-foreground" }),
        e(
          "span",
          { className: "text-2xl font-semibold tabular-nums" },
          String(value),
        ),
        e("span", { className: "text-sm text-muted-foreground" }, label),
      ),
    ),
  );
}

/** Per-server tab body (serverTabs contribution) */
function ServerTab(props: { serverId?: string }) {
  const { React } = window.Kubek!;
  return React.createElement(
    "div",
    { className: "p-4 text-sm text-muted-foreground" },
    `Sentinel stats for ${props.serverId ?? "this server"}`,
  );
}
const SettingsPanel = SettingsForm;

function statCard(
  e: NonNullable<Window["Kubek"]>["React"]["createElement"],
  ui: NonNullable<Window["Kubek"]>["ui"],
  Icon: unknown,
  label: string,
  value: number,
) {
  return e(
    ui.Card,
    { key: label },
    e(
      ui.CardContent,
      { className: "flex items-center gap-3 py-4" },
      e(Icon, { className: "size-5 text-muted-foreground" }),
      e(
        "div",
        { className: "flex flex-col" },
        e("span", { className: "text-2xl font-semibold" }, String(value)),
        e("span", { className: "text-xs text-muted-foreground" }, label),
      ),
    ),
  );
}

const frontendModule: KubekFrontendModule = {
  components: {
    Panel,
    DashboardHeader,
    ConsoleActions,
    SettingsFooter,
    ServerTab,
    DashboardWidget,
    SettingsPanel,
  },
};

export default frontendModule;
