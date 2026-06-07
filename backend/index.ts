import type {
  ExtRequest,
  ExtResponse,
  KubekExtensionContext,
  ServerStatus,
} from "@kubekpanel/extension-sdk";

/**
 * Sentinel backend
 *
 * Each block is tagged with the capability it uses. A ctx.* call throws if that capability wasn't
 * granted on install, so drop the blocks (and the capability in the manifest) you don't need
 */

/** Per-server counters, kept in the extension's isolated KV store (storage) */
interface ServerStats {
  starts: number;
  crashes: number;
  players: number;
  lastStatus: ServerStatus | "unknown";
  lastEventAt: string;
}

const STATS_PREFIX = "stats:";
const emptyStats = (): ServerStats => ({
  starts: 0,
  crashes: 0,
  players: 0,
  lastStatus: "unknown",
  lastEventAt: "",
});

export async function activate(ctx: KubekExtensionContext): Promise<void> {
  ctx.logger.info(
    `sentinel ${ctx.version} activating - data dir ${ctx.dataDir}`,
  );

  // storage - KV is namespaced per extension, keys never collide with other extensions
  const statsKey = (serverId: string) => `${STATS_PREFIX}${serverId}`;
  const readStats = (serverId: string): ServerStats =>
    ctx.storage.get<ServerStats>(statsKey(serverId)) ?? emptyStats();
  const writeStats = (
    serverId: string,
    patch: Partial<ServerStats>,
  ): ServerStats => {
    const next = { ...readStats(serverId), ...patch, lastEventAt: nowIso() };
    ctx.storage.set(statsKey(serverId), next);
    return next;
  };

  // settings - ctx.config is backed by settingsSchema in the manifest (covers every field type here)
  const cfg = {
    enabled: () => ctx.config.get<boolean>("enabled") ?? true,
    prefix: () => ctx.config.get<string>("messagePrefix") ?? "[Sentinel]",
    crashAlertThreshold: () =>
      ctx.config.get<number>("crashAlertThreshold") ?? 3,
    notifyOn: () => ctx.config.get<string[]>("notifyOn") ?? [],
    notifyStyle: () => ctx.config.get<string>("notifyStyle") ?? "plain",
    webhookUrl: () => ctx.config.get<string>("webhookUrl") ?? "",
  };

  // servers:read
  const serverName = (serverId: string): string =>
    ctx.servers.get(serverId)?.name ?? serverId;

  // http:outbound - push a notification to the configured webhook
  async function notify(event: string, text: string): Promise<void> {
    if (!cfg.enabled() || !cfg.notifyOn().includes(event)) return;
    const url = cfg.webhookUrl();
    if (!url) return;
    const message = `${cfg.prefix()} ${text}`.trim();
    const body =
      cfg.notifyStyle() === "discord"
        ? { content: message }
        : cfg.notifyStyle() === "slack"
          ? { text: message }
          : { event, text: message };
    try {
      await ctx.http.post(url, body);
    } catch (err) {
      ctx.logger.warn(`webhook delivery failed: ${String(err)}`);
    }
  }

  // Event subscriptions - one family per capability. The host unsubscribes them all on deactivate

  // events:server
  ctx.events.on("server.started", (e) => {
    const s = writeStats(e.serverId, {
      starts: readStats(e.serverId).starts + 1,
      lastStatus: "running",
    });
    ctx.logger.info(
      `server ${serverName(e.serverId)} started (pid ${e.pid ?? "?"}, port ${e.port ?? "?"})`,
    );
    ctx.events.emit("ext.sentinel.serverUp", {
      serverId: e.serverId,
      starts: s.starts,
    });
    void notify("started", `✅ ${serverName(e.serverId)} started`);
  });

  ctx.events.on("server.running", (e) =>
    writeStats(e.serverId, { lastStatus: "running" }),
  );

  ctx.events.on("server.stopped", (e) => {
    writeStats(e.serverId, { lastStatus: "stopped", players: 0 });
    void notify(
      "stopped",
      `🛑 ${serverName(e.serverId)} stopped (exit ${e.exitCode ?? "?"})`,
    );
  });

  // Sentinel only records and alerts
  ctx.events.on("server.crashed", (e) => {
    const stats = writeStats(e.serverId, {
      crashes: readStats(e.serverId).crashes + 1,
      lastStatus: "stopped",
    });
    ctx.logger.warn(
      `server ${serverName(e.serverId)} crashed (exit ${e.exitCode ?? "?"}, attempt ${e.restartAttempts})`,
    );
    void notify(
      "crashed",
      `💥 ${serverName(e.serverId)} crashed (exit ${e.exitCode ?? "?"})`,
    );
    // Escalate when a server keeps crashing - probably needs a human
    const threshold = cfg.crashAlertThreshold();
    if (threshold > 0 && stats.crashes % threshold === 0) {
      void notify(
        "crashed",
        `🚨 ${serverName(e.serverId)} has crashed ${stats.crashes} times - needs attention`,
      );
    }
  });

  // events:logs - pattern match on the console stream
  ctx.events.on("server.log", (e) => {
    const line = e.line.line ?? "";
    if (/\b(OutOfMemoryError|Exception in server tick loop)\b/.test(line)) {
      ctx.logger.warn(`fault pattern in ${e.serverId}: ${line.slice(0, 120)}`);
      void notify(
        "crashed",
        `⚠️ ${serverName(e.serverId)} logged a fault: ${line.slice(0, 120)}`,
      );
    }
  });

  // events:players
  ctx.events.on("player.joined", (e) => {
    const s = writeStats(e.serverId, {
      players: readStats(e.serverId).players + 1,
    });
    void notify(
      "player_join",
      `➕ ${e.player} joined ${serverName(e.serverId)} (${s.players} online)`,
    );
  });
  ctx.events.on("player.left", (e) => {
    const s = writeStats(e.serverId, {
      players: Math.max(0, readStats(e.serverId).players - 1),
    });
    void notify(
      "player_leave",
      `➖ ${e.player} left ${serverName(e.serverId)} (${s.players} online)`,
    );
  });

  // events:tasks
  ctx.events.on("task.completed", (e) =>
    ctx.logger.info(`core task ${e.taskId} finished: ${e.status}`),
  );

  // events:backups
  ctx.events.on(
    "backup.created",
    (e) =>
      void notify(
        "backup",
        `💾 Backup ${e.backupId} created for ${serverName(e.serverId)}`,
      ),
  );

  // events:auth
  ctx.events.on("user.login", (e) =>
    ctx.logger.info(`panel login: user ${e.userId} from ${e.ip}`),
  );

  // events:files
  ctx.events.on("file.changed", (e) =>
    ctx.logger.info(`file changed on ${e.serverId}: ${e.path}`),
  );

  // http:routes - served under /api/ext/com.kubek.sentinel/*. The host checks each route's
  // permission against the caller before the handler runs
  ctx.http.registerRoutes([
    {
      method: "GET",
      path: "/status",
      permission: "ext.sentinel.view",
      handler: (_req: ExtRequest, res: ExtResponse) => {
        const servers = ctx.servers.list(); // servers:read
        const perServer = servers.map((srv) => ({
          id: srv.id,
          name: srv.name,
          status: srv.status,
          ...readStats(srv.id),
        }));
        const totals = perServer.reduce(
          (acc, s) => ({
            starts: acc.starts + s.starts,
            crashes: acc.crashes + s.crashes,
            players: acc.players + s.players,
          }),
          { starts: 0, crashes: 0, players: 0 },
        );
        res.json({ enabled: cfg.enabled(), totals, servers: perServer });
      },
    },
    {
      // Operator action: push an in-game announcement to one server
      method: "POST",
      path: "/servers/:id/announce",
      permission: "ext.sentinel.control",
      handler: async (req: ExtRequest, res: ExtResponse) => {
        const id = req.params.id;
        if (!ctx.servers.get(id)) {
          res.status(404).json({ error: "unknown server" });
          return;
        }
        const message =
          (req.body as { message?: string } | null)?.message ??
          "Sentinel is watching 👀";
        const ok = await ctx.servers.sendCommand(id, `say ${message}`); // servers:control
        res.json({ ok });
      },
    },
    {
      // Broadcast a console command to every running server, tracked as a task with progress
      method: "POST",
      path: "/broadcast",
      permission: "ext.sentinel.control",
      handler: async (req: ExtRequest, res: ExtResponse) => {
        const command = (req.body as { command?: string } | null)?.command;
        if (!command) {
          res.status(400).json({ error: "command is required" });
          return;
        }
        const running = ctx.servers
          .list()
          .filter((s) => s.status === "running"); // servers:read
        const taskId = ctx.tasks.create("sentinel.broadcast", {
          command,
          count: running.length,
        }); // tasks
        let done = 0;
        for (const srv of running) {
          await ctx.servers.sendCommand(srv.id, command); // servers:control
          done += 1;
          ctx.tasks.update(taskId, {
            progress: Math.round((done / Math.max(1, running.length)) * 100),
          });
        }
        ctx.tasks.update(taskId, {
          status: "success",
          message: `sent to ${done} server(s)`,
        });
        res.json({ ok: true, sent: done });
      },
    },
    {
      method: "GET",
      path: "/config",
      permission: "ext.sentinel.configure",
      handler: (_req: ExtRequest, res: ExtResponse) => {
        // Never echo the secret back - report only whether it's set
        res.json({
          enabled: cfg.enabled(),
          messagePrefix: cfg.prefix(),
          crashAlertThreshold: cfg.crashAlertThreshold(),
          notifyOn: cfg.notifyOn(),
          notifyStyle: cfg.notifyStyle(),
          webhookConfigured: cfg.webhookUrl().length > 0,
        });
      },
    },
    {
      method: "POST",
      path: "/config",
      permission: "ext.sentinel.configure",
      handler: (req: ExtRequest, res: ExtResponse) => {
        // Explicit permission check (permissions) on top of the route-level gate
        if (!ctx.permissions.has(req.user, "ext.sentinel.configure")) {
          res.status(403).json({ error: "forbidden" });
          return;
        }
        const body = (req.body ?? {}) as Record<string, unknown>;
        const allowed = [
          "enabled",
          "messagePrefix",
          "crashAlertThreshold",
          "notifyOn",
          "notifyStyle",
          "webhookUrl",
        ];
        for (const key of allowed) {
          if (key in body) ctx.config.set(key, body[key]); // settings
        }
        res.json({ ok: true });
      },
    },
    {
      method: "POST",
      path: "/test-webhook",
      permission: "ext.sentinel.configure",
      handler: async (_req: ExtRequest, res: ExtResponse) => {
        const url = cfg.webhookUrl();
        if (!url) {
          res.status(400).json({ error: "no webhook configured" });
          return;
        }
        try {
          const r = await ctx.http.fetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              content: `${cfg.prefix()} 🔔 test notification`,
            }),
          });
          res.json({ ok: r.ok, status: r.status });
        } catch (err) {
          res.status(502).json({ ok: false, error: String(err) });
        }
      },
    },
  ]);

  // commands - registered into the extension registry; the host surfaces it where commands run
  ctx.commands.register({
    id: "sentinel.testWebhook",
    title: "Sentinel: send test notification",
    icon: "Bell",
    permission: "ext.sentinel.configure",
    run: async () => {
      await notify("crashed", "🔔 test notification (from command)");
    },
  });

  ctx.logger.info("sentinel active - all capability families wired");
}

export async function deactivate(): Promise<void> {
  // Subscriptions, routes and commands are torn down by the host on disable
}

function nowIso(): string {
  return new Date().toISOString();
}
