export function renderDashboardHtml(options: {
  authRequired: boolean;
}): string {
  const authFlag = options.authRequired ? "true" : "false";
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>whatsapp-guard — OpenClaw</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    :root {
      --canvas: #ffffff;
      --rail: #f7f6f2;
      --subtle: #fbfaf7;
      --hover: #f0eee8;
      --active: #eae7df;
      --line: #e6e3da;
      --line-strong: #d4d0c5;
      --ink: #181715;
      --ink-2: #54514a;
      --ink-3: #858075;
      --wa: #0e6f56;
      --wa-hover: #0a5642;
      --wa-tint: #e8f5f0;
      --staff-tint: #ebf3fa;
      --staff-ink: #165282;
      --warn-tint: #fcf3e0;
      --warn-ink: #92540a;
      --danger: #b42318;
      --danger-tint: #fef0ee;
      --font: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      --mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }

    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; overflow: hidden; }
    body {
      font-family: var(--font);
      font-size: 13px;
      color: var(--ink);
      background: var(--canvas);
      -webkit-font-smoothing: antialiased;
    }

    /* Full-bleed Workbench Shell */
    .app {
      display: grid;
      grid-template-columns: 204px minmax(0, 1fr);
      grid-template-rows: 48px minmax(0, 1fr);
      height: 100vh;
      width: 100vw;
      overflow: hidden;
    }
    .app.rail-hidden {
      grid-template-columns: minmax(0, 1fr);
    }
    .app.rail-hidden .rail {
      display: none;
    }

    /* Left Rail */
    .rail {
      grid-row: 1 / 3;
      background: var(--rail);
      border-right: 1px solid var(--line);
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    .rail-brand {
      height: 48px;
      padding: 0 14px;
      display: flex;
      align-items: center;
      gap: 8px;
      border-bottom: 1px solid var(--line);
      font-weight: 700;
      font-size: 13.5px;
      letter-spacing: -0.02em;
    }
    .rail-brand svg {
      width: 17px;
      height: 17px;
      color: var(--wa);
      flex-shrink: 0;
    }
    .rail-nav {
      padding: 10px 8px;
      display: flex;
      flex-direction: column;
      gap: 1px;
      flex: 1;
    }
    .nav-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      padding: 7px 10px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--ink-2);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      text-align: left;
    }
    .nav-item:hover { background: var(--hover); color: var(--ink); }
    .nav-item.active { background: var(--active); color: var(--ink); font-weight: 600; }
    .nav-left { display: flex; align-items: center; gap: 8px; }
    .nav-item svg {
      width: 15px;
      height: 15px;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
      opacity: 0.72;
    }
    .nav-item.active svg { opacity: 1; color: var(--wa); }
    .nav-count {
      font-family: var(--mono);
      font-size: 11px;
      color: var(--ink-3);
    }

    .rail-meta {
      padding: 10px 14px;
      border-top: 1px solid var(--line);
      font-size: 11.5px;
      color: var(--ink-3);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    /* Top Command Bar */
    .cmdbar {
      height: 48px;
      padding: 0 18px;
      border-bottom: 1px solid var(--line);
      background: var(--canvas);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      min-width: 0;
    }
    .cmd-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      overflow: hidden;
    }
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #a8a29e;
      flex-shrink: 0;
    }
    .status-dot.connected { background: var(--wa); }
    .status-dot.qr { background: #d97706; }
    .status-dot.connecting { background: #0284c7; }
    .status-dot.disconnected,
    .status-dot.logged_out { background: var(--danger); }
    .cmd-status {
      font-weight: 600;
      font-size: 13px;
      white-space: nowrap;
    }
    .cmd-status.disconnected,
    .cmd-status.logged_out { color: var(--danger); }
    .cmd-phone {
      font-family: var(--mono);
      font-size: 12px;
      color: var(--ink-2);
      white-space: nowrap;
    }
    .cmd-sep { color: var(--line-strong); }
    .cmd-metrics {
      font-size: 12px;
      color: var(--ink-3);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .cmd-metrics b {
      color: var(--ink);
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .cmd-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    /* Workspace Area */
    .workspace {
      min-height: 0;
      min-width: 0;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .view { display: none; height: 100%; min-height: 0; }
    .view.active { display: flex; flex-direction: column; }

    /* Buttons & Inputs */
    button {
      font-family: inherit;
      font-size: 12px;
      font-weight: 550;
      padding: 5px 10px;
      border-radius: 5px;
      border: 1px solid var(--line-strong);
      background: var(--canvas);
      color: var(--ink);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
    }
    button:hover { background: var(--subtle); border-color: #bcb7aa; }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    button.loading { pointer-events: none; opacity: 0.78; }
    .btn-spin {
      width: 12px;
      height: 12px;
      border: 1.8px solid currentColor;
      border-right-color: transparent;
      border-radius: 50%;
      display: inline-block;
      animation: spin 0.6s linear infinite;
      flex-shrink: 0;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    button.solid {
      background: var(--ink);
      border-color: var(--ink);
      color: #fff;
    }
    button.solid:hover { background: #2e2c28; }
    button.wa {
      background: var(--wa);
      border-color: var(--wa);
      color: #fff;
    }
    button.wa:hover { background: var(--wa-hover); }
    button.ghost {
      border-color: transparent;
      background: transparent;
      color: var(--ink-2);
    }
    button.ghost:hover { background: var(--hover); color: var(--ink); }
    button.danger {
      color: var(--danger);
      border-color: #f0c7c3;
    }
    button.danger:hover { background: var(--danger-tint); }

    input, select, textarea {
      font-family: inherit;
      font-size: 12.5px;
      padding: 6px 9px;
      border: 1px solid var(--line-strong);
      border-radius: 5px;
      background: var(--canvas);
      color: var(--ink);
      outline: none;
    }
    input:focus, select:focus, textarea:focus {
      border-color: var(--ink);
    }
    textarea { font-family: var(--mono); font-size: 12px; resize: vertical; }

    /* VIEW 1: LIVE OPS (Full-bleed 2-pane split) */
    .ops-split {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(260px, 320px);
      flex: 1;
      min-height: 0;
      min-width: 0;
      overflow: hidden;
    }
    .ops-split.side-hidden {
      grid-template-columns: minmax(0, 1fr);
    }
    .ops-split.side-hidden .ops-main {
      border-right: 0;
    }
    .ops-split.side-hidden .ops-side {
      display: none;
    }
    .ops-main {
      display: flex;
      flex-direction: column;
      min-height: 0;
      min-width: 0;
      overflow: hidden;
      border-right: 1px solid var(--line);
    }
    .ops-side {
      display: flex;
      flex-direction: column;
      min-height: 0;
      min-width: 0;
      overflow: hidden;
      background: var(--subtle);
    }

    .pane-bar {
      height: 46px;
      padding: 0 14px;
      border-bottom: 1px solid var(--line);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-shrink: 0;
      background: var(--canvas);
    }
    .pane-bar.sub {
      height: 38px;
    }
    .pane-title {
      font-size: 11.5px;
      font-weight: 650;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--ink-2);
    }

    /* QR Modal content */
    .qr-modal-box {
      max-width: 360px;
    }
    .qr-modal-body {
      padding: 20px 20px 16px;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    .qr-svg-box {
      background: #fff;
      border: 1px solid var(--line);
      padding: 12px;
      border-radius: 6px;
      line-height: 0;
      width: 224px;
      height: 224px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .qr-svg-box svg { width: 200px; height: 200px; display: block; }
    .qr-modal-steps {
      margin: 14px 0 0;
      padding: 0;
      list-style: none;
      font-size: 12px;
      color: var(--ink-2);
      line-height: 1.6;
      text-align: left;
      width: 100%;
    }

    /* Recent Inbox inside Ops Main */
    .ops-inbox {
      flex: 1;
      min-height: 0;
      min-width: 0;
      display: grid;
      grid-template-columns: minmax(190px, 240px) minmax(0, 1fr);
    }
    .thread-list {
      border-right: 1px solid var(--line);
      overflow-y: auto;
      min-height: 0;
      min-width: 0;
    }
    .thread-search {
      height: 46px;
      padding: 0 10px;
      border-bottom: 1px solid var(--line);
      display: flex;
      align-items: center;
      gap: 6px;
      position: sticky;
      top: 0;
      background: var(--canvas);
      z-index: 2;
    }
    .thread-search input { width: 100%; }
    .thread-row {
      padding: 10px 12px;
      border-bottom: 1px solid #f2f0ea;
      cursor: pointer;
    }
    .thread-row:hover { background: var(--subtle); }
    .thread-row.active { background: var(--wa-tint); }
    .thread-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
    }
    .thread-name { font-weight: 600; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .thread-phone {
      font-family: var(--mono);
      font-size: 11px;
      color: var(--ink-3);
      margin-top: 1px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .thread-time { font-family: var(--mono); font-size: 10.5px; color: var(--ink-3); flex-shrink: 0; }
    .thread-preview {
      margin-top: 3px;
      font-size: 12px;
      color: var(--ink-2);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .thread-view {
      display: flex;
      flex-direction: column;
      min-height: 0;
      min-width: 0;
      background: #f5f3ee;
    }
    .thread-head {
      min-height: 46px;
      padding: 6px 12px;
      background: var(--canvas);
      border-bottom: 1px solid var(--line);
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px 10px;
      flex-shrink: 0;
    }
    .thread-msgs {
      flex: 1;
      overflow-y: auto;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .msg {
      max-width: 76%;
      padding: 7px 11px;
      border-radius: 7px;
      font-size: 12.5px;
      line-height: 1.45;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .msg.inbound { align-self: flex-start; background: #fff; border: 1px solid var(--line); }
    .msg.outbound_bot { align-self: flex-end; background: var(--wa-tint); border: 1px solid #c9e6db; }
    .msg.outbound_staff { align-self: flex-end; background: var(--staff-tint); border: 1px solid #c7dff2; }
    .msg-meta {
      font-size: 10.5px;
      color: var(--ink-3);
      margin-bottom: 2px;
      display: flex;
      gap: 6px;
      align-items: center;
      flex-wrap: wrap;
    }
    .msg-tok {
      font-family: var(--mono);
      font-size: 10px;
      padding: 0 5px;
      border-radius: 3px;
      background: rgba(14, 111, 86, 0.12);
      color: var(--wa);
    }

    .composer {
      padding: 12px 14px;
      background: var(--canvas);
      border-top: 1px solid var(--line);
      display: flex;
      gap: 9px;
      align-items: flex-end;
      flex-shrink: 0;
    }
    .composer input.to-input {
      width: 175px;
      height: 42px;
      flex-shrink: 0;
      font-family: var(--mono);
      font-size: 12px;
    }
    .composer textarea.text-input {
      flex: 1;
      min-width: 0;
      min-height: 42px;
      max-height: 120px;
      padding: 10px 12px;
      font-family: var(--font);
      font-size: 13.5px;
      line-height: 1.4;
      resize: none;
    }
    .composer .composer-actions {
      display: flex;
      align-items: center;
      gap: 10px;
      height: 42px;
      flex-shrink: 0;
    }
    .composer .send-btn {
      height: 42px;
      padding: 0 18px;
      font-size: 13px;
      font-weight: 600;
    }

    /* Right Inspector: Handover + Live Stream */
    .handover-box {
      border-bottom: 1px solid var(--line);
      display: flex;
      flex-direction: column;
      max-height: 44%;
      min-height: 170px;
    }
    .ho-form {
      padding: 8px 12px;
      border-bottom: 1px solid var(--line);
      display: flex;
      gap: 6px;
      background: var(--canvas);
    }
    .ho-form input { flex: 1; min-width: 0; }
    .ho-list {
      overflow-y: auto;
      flex: 1;
    }
    .ho-row {
      padding: 8px 12px;
      border-bottom: 1px solid #efede7;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      background: var(--canvas);
    }
    .ho-jid { font-family: var(--mono); font-size: 11.5px; font-weight: 500; }
    .ho-sub { font-size: 11px; color: var(--ink-3); }

    .log-box {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
    .log-stream {
      flex: 1;
      overflow-y: auto;
      padding: 8px 12px;
      font-family: var(--mono);
      font-size: 11px;
      line-height: 1.6;
    }
    .log-line {
      padding: 3px 0;
      border-bottom: 1px dashed #ebe8e0;
      word-break: break-word;
    }
    .log-line:last-child { border-bottom: 0; }
    .log-t { color: var(--ink-3); margin-right: 6px; }
    .log-warn { color: var(--warn-ink); }
    .log-error { color: var(--danger); }

    /* VIEW 2: SQLITE STUDIO (Full-bleed spreadsheet grid) */
    .db-toolbar {
      padding: 8px 16px;
      border-bottom: 1px solid var(--line);
      background: var(--subtle);
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      flex-shrink: 0;
    }
    .db-toolbar input { width: 200px; }
    .db-toolbar select { width: 155px; }
    .db-spacer { flex: 1; }
    .db-meta-strip {
      font-family: var(--mono);
      font-size: 11.5px;
      color: var(--ink-3);
      padding: 6px 16px;
      border-bottom: 1px solid var(--line);
      background: var(--canvas);
      display: flex;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      flex-shrink: 0;
    }
    .db-grid-wrap {
      flex: 1;
      min-height: 0;
      overflow: auto;
      padding: 14px 16px;
      background: var(--subtle);
    }
    .db-table-frame {
      background: var(--canvas);
      border: 1px solid var(--line);
      border-radius: 6px;
      overflow: hidden;
    }
    table.grid {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      table-layout: fixed;
    }
    table.grid th, table.grid td {
      padding: 8px 14px;
      height: 38px;
      border-bottom: 1px solid var(--line);
      border-right: 1px solid #f0eee8;
      text-align: left;
      vertical-align: middle;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-variant-numeric: tabular-nums;
    }
    table.grid th:last-child, table.grid td:last-child { border-right: 0; }
    table.grid tbody tr:last-child td { border-bottom: 0; }
    table.grid th {
      height: 36px;
      position: sticky;
      top: 0;
      background: var(--rail);
      font-size: 11px;
      font-weight: 600;
      color: var(--ink-2);
      z-index: 2;
      user-select: none;
    }
    table.grid tbody tr {
      cursor: pointer;
      content-visibility: auto;
      contain-intrinsic-size: 38px;
    }
    table.grid tbody tr:nth-child(even) td { background: #fcfbf9; }
    table.grid tbody tr:hover td { background: var(--hover); }
    table.grid tbody tr.selected td { background: var(--wa-tint); }
    table.grid td.num, table.grid th.num { text-align: right; }
    .cell-empty { color: var(--ink-3); }

    .row-inspector {
      border-top: 1px solid var(--line-strong);
      background: var(--subtle);
      display: none;
      flex-direction: column;
      max-height: 34%;
      flex-shrink: 0;
    }
    .row-inspector.open { display: flex; }
    .row-inspector-head {
      padding: 7px 14px;
      border-bottom: 1px solid var(--line);
      background: var(--canvas);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 12px;
    }
    .row-inspector-body {
      padding: 10px 14px;
      overflow-y: auto;
      display: grid;
      grid-template-columns: 260px 1fr;
      gap: 14px;
      font-size: 12px;
    }
    .row-kv {
      display: grid;
      grid-template-columns: 82px 1fr;
      gap: 4px 8px;
      align-content: start;
      font-size: 11.5px;
    }
    .row-kv .k { color: var(--ink-3); }
    .row-text-full {
      background: var(--canvas);
      border: 1px solid var(--line);
      border-radius: 5px;
      padding: 9px 11px;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 12.5px;
      line-height: 1.5;
      max-height: 140px;
      overflow-y: auto;
    }
    .dir-pill {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 4px;
      font-family: var(--mono);
      font-size: 10.5px;
      font-weight: 500;
    }
    .dir-inbound { background: #f2f1ed; color: var(--ink-2); }
    .dir-outbound_bot { background: var(--wa-tint); color: var(--wa); }
    .dir-outbound_staff { background: var(--staff-tint); color: var(--staff-ink); }

    .db-sql-drawer {
      border-top: 1px solid var(--line-strong);
      background: var(--rail);
      display: none;
      flex-direction: column;
      max-height: 45%;
      flex-shrink: 0;
    }
    .db-sql-drawer.open { display: flex; }
    .db-sql-head {
      padding: 7px 14px;
      border-bottom: 1px solid var(--line);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .db-sql-body {
      padding: 10px 14px;
      overflow: auto;
    }
    .db-table-tabs {
      display: inline-flex;
      border: 1px solid var(--line-strong);
      border-radius: 5px;
      overflow: hidden;
      background: var(--canvas);
    }
    .db-table-tab {
      border: 0;
      border-radius: 0;
      padding: 5px 11px;
      font-family: var(--mono);
      font-size: 11.5px;
      color: var(--ink-2);
      background: transparent;
    }
    .db-table-tab:hover { background: var(--hover); }
    .db-table-tab.active { background: var(--ink); color: #fff; }
    .db-footer {
      height: 50px;
      padding: 0 18px 8px;
      border-top: 1px solid var(--line);
      background: var(--canvas);
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      color: var(--ink-3);
      flex-shrink: 0;
    }

    /* VIEW 4: PERSONALITY AI EDITOR */
    .persona-shell {
      display: grid;
      grid-template-columns: 236px 1fr;
      height: 100%;
      min-height: 0;
      min-width: 0;
      overflow: hidden;
    }
    .persona-list {
      border-right: 1px solid var(--line);
      background: var(--subtle);
      display: flex;
      flex-direction: column;
      min-height: 0;
      overflow-y: auto;
    }
    .persona-scope-bar {
      padding: 8px 10px;
      border-bottom: 1px solid var(--line);
      background: var(--canvas);
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }
    .persona-scope-btn {
      justify-content: center;
      font-size: 11.5px;
      padding: 5px 8px;
    }
    .persona-scope-btn.active {
      background: var(--ink);
      border-color: var(--ink);
      color: #fff;
    }
    .persona-dir {
      padding: 10px 12px;
      border-bottom: 1px solid var(--line);
      font-family: var(--mono);
      font-size: 11px;
      color: var(--ink-3);
      word-break: break-all;
      background: var(--canvas);
    }
    .persona-item {
      padding: 10px 12px;
      border: 0;
      border-bottom: 1px solid #f0eee8;
      background: transparent;
      width: 100%;
      text-align: left;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 3px;
      border-radius: 0;
    }
    .persona-item:hover { background: var(--hover); }
    .persona-item.active { background: var(--active); box-shadow: inset 3px 0 0 var(--wa); }
    .persona-item-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      width: 100%;
    }
    .persona-name { font-family: var(--mono); font-size: 12px; font-weight: 600; color: var(--ink); }
    .persona-desc { font-size: 11px; color: var(--ink-3); line-height: 1.35; white-space: normal; }
    .persona-badge {
      font-family: var(--mono);
      font-size: 10px;
      padding: 1px 5px;
      border-radius: 4px;
      background: #efede7;
      color: var(--ink-3);
    }
    .persona-badge.exists { background: var(--wa-tint); color: var(--wa); }
    .persona-editor-pane {
      display: flex;
      flex-direction: column;
      min-height: 0;
      min-width: 0;
      background: var(--canvas);
    }
    .persona-editor-bar {
      padding: 10px 20px;
      border-bottom: 1px solid var(--line);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-shrink: 0;
    }
    .persona-editor-wrap {
      flex: 1;
      min-height: 0;
      padding: 16px 20px 20px;
      display: flex;
      flex-direction: column;
      background: var(--subtle);
    }
    .persona-textarea {
      flex: 1;
      width: 100%;
      height: 100%;
      padding: 14px 16px;
      font-family: var(--mono);
      font-size: 13px;
      line-height: 1.65;
      border: 1px solid var(--line-strong);
      border-radius: 6px;
      background: var(--canvas);
      color: var(--ink);
      resize: none;
    }

    /* VIEW 3: SETTINGS (Full-width, synced scroll-spy TOC) */
    .settings-shell {
      display: grid;
      grid-template-columns: 188px 1fr;
      height: 100%;
      min-height: 0;
      min-width: 0;
      overflow: hidden;
    }
    .settings-toc {
      border-right: 1px solid var(--line);
      padding: 12px 8px;
      background: var(--subtle);
      display: flex;
      flex-direction: column;
      gap: 2px;
      overflow-y: auto;
      min-height: 0;
    }
    .toc-link {
      width: 100%;
      padding: 7px 10px;
      border: 0;
      border-radius: 5px;
      background: transparent;
      font-size: 12.5px;
      font-weight: 500;
      color: var(--ink-2);
      text-align: left;
      cursor: pointer;
    }
    .toc-link:hover { background: var(--hover); color: var(--ink); }
    .toc-link.active { background: var(--active); color: var(--ink); font-weight: 600; }
    .settings-main {
      display: flex;
      flex-direction: column;
      min-height: 0;
      min-width: 0;
      overflow: hidden;
    }
    .settings-bar {
      flex-shrink: 0;
      background: var(--canvas);
      border-bottom: 1px solid var(--line);
      padding: 10px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .settings-scroll {
      position: relative;
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
    }
    .settings-col {
      width: 100%;
      max-width: 100%;
      padding: 16px 24px 75vh;
    }
    .settings-raw-wrap {
      width: 100%;
      height: 100%;
      padding: 16px 24px 20px;
      display: none;
      flex-direction: column;
    }
    .settings-raw-wrap textarea {
      flex: 1;
      width: 100%;
      min-height: 360px;
      resize: none;
      line-height: 1.5;
    }
    .sec-head {
      margin: 26px 0 10px;
      padding-bottom: 7px;
      border-bottom: 1px solid var(--line);
      font-size: 13px;
      font-weight: 700;
      letter-spacing: -0.01em;
      scroll-margin-top: 16px;
    }
    .sec-head:first-child { margin-top: 6px; }
    .set-row {
      display: grid;
      grid-template-columns: 240px 1fr;
      gap: 16px;
      align-items: center;
      padding: 9px 0;
      border-bottom: 1px solid #f2f0ea;
    }
    .set-row.top { align-items: start; }
    .set-label { font-size: 12.5px; font-weight: 550; color: var(--ink); }
    .set-hint { font-size: 11.5px; color: var(--ink-3); margin-top: 2px; }
    .set-row input[type="text"],
    .set-row input[type="number"],
    .set-row input[type="password"],
    .set-row textarea { width: 100%; }
    .toggle {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      font-size: 12.5px;
      color: var(--ink-2);
    }
    .toggle input { width: 15px; height: 15px; accent-color: var(--wa); margin: 0; }

    .rule-row {
      border: 1px solid var(--line);
      border-radius: 6px;
      padding: 10px 12px;
      margin-bottom: 8px;
      background: var(--subtle);
    }
    .rule-top {
      display: grid;
      grid-template-columns: 120px 100px 1fr auto;
      gap: 8px;
      margin-bottom: 7px;
    }

    /* Toast & Auth */
    .toast {
      position: fixed;
      right: 18px;
      bottom: 18px;
      background: var(--ink);
      color: #fff;
      padding: 8px 13px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 500;
      display: none;
      z-index: 99;
    }
    .toast.error { background: var(--danger); }

    .auth-mask {
      position: fixed;
      inset: 0;
      background: var(--rail);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
      z-index: 120;
    }
    .auth-mask.show { display: flex; }
    .modal-mask {
      position: fixed;
      inset: 0;
      background: rgba(24, 23, 21, 0.38);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
      z-index: 100;
    }
    .modal-mask.show { display: flex; }
    .auth-card, .modal-box {
      background: var(--canvas);
      border: 1px solid var(--line-strong);
      border-radius: 7px;
      width: 100%;
      max-width: 390px;
      box-shadow: 0 12px 28px rgba(24, 23, 21, 0.14);
      overflow: hidden;
    }
    .auth-card {
      padding: 24px;
      max-width: 360px;
      box-shadow: 0 4px 16px rgba(24, 23, 21, 0.06);
    }
    .auth-brand {
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 700;
      font-size: 13.5px;
      margin-bottom: 16px;
      color: var(--ink);
    }
    .auth-brand svg { width: 17px; height: 17px; color: var(--wa); }
    .auth-field { margin-bottom: 11px; }
    .auth-field label {
      display: block;
      font-size: 12px;
      font-weight: 550;
      color: var(--ink-2);
      margin-bottom: 4px;
    }
    .auth-field input { width: 100%; }
    .auth-err {
      color: var(--danger);
      font-size: 12px;
      margin-bottom: 10px;
      min-height: 16px;
    }
    .modal-head {
      padding: 13px 16px;
      border-bottom: 1px solid var(--line);
      font-weight: 650;
      font-size: 13.5px;
      color: var(--ink);
    }
    .modal-body {
      padding: 14px 16px;
      font-size: 12.5px;
      line-height: 1.55;
      color: var(--ink-2);
    }
    .modal-foot {
      padding: 10px 16px;
      border-top: 1px solid var(--line);
      background: var(--subtle);
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .muted { color: var(--ink-3); font-size: 12px; }
    .mono { font-family: var(--mono); }

    @media (max-width: 1024px) {
      html, body { overflow: auto; }
      .app { grid-template-columns: 1fr; grid-template-rows: auto auto 1fr; height: auto; }
      .rail { grid-row: auto; border-right: 0; border-bottom: 1px solid var(--line); }
      .rail-nav { flex-direction: row; overflow-x: auto; }
      .rail-meta { display: none; }
      .ops-split, .ops-inbox, .settings-shell { grid-template-columns: 1fr; }
      .settings-toc { display: none; }
      .set-row { grid-template-columns: 1fr; gap: 6px; }
    }
  </style>
</head>
<body>
  <div id="qrModal" class="modal-mask" onclick="if(event.target===this) closeQrModal()">
    <div class="modal-box qr-modal-box" role="dialog" aria-modal="true" aria-labelledby="qrModalTitle">
      <div class="modal-head" style="display:flex;align-items:center;justify-content:space-between">
        <span id="qrModalTitle">Tautkan WhatsApp</span>
        <button class="ghost" style="padding:2px 6px" onclick="closeQrModal()" aria-label="Tutup">&times;</button>
      </div>
      <div class="qr-modal-body">
        <div id="qrSvgWrap" class="qr-svg-box">
          <div class="muted" style="display:flex;align-items:center;gap:8px"><span class="btn-spin"></span>Menyiapkan QR...</div>
        </div>
        <ol class="qr-modal-steps">
          <li>1. Buka WhatsApp di HP &rarr; <b>Perangkat Tertaut</b>.</li>
          <li>2. Pilih <b>Tautkan Perangkat</b> lalu arahkan ke kode QR.</li>
        </ol>
        <div id="connError" class="muted" style="color:var(--danger);margin-top:8px;width:100%;text-align:left"></div>
      </div>
      <div class="modal-foot">
        <button onclick="connAction('reconnect', this)">Muat Ulang</button>
        <button class="solid" onclick="closeQrModal()">Tutup</button>
      </div>
    </div>
  </div>

  <div id="confirmModal" class="modal-mask" onclick="if(event.target===this) closeConfirmModal()">
    <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="confirmModalTitle">
      <div id="confirmModalTitle" class="modal-head">Konfirmasi</div>
      <div id="confirmModalBody" class="modal-body"></div>
      <div class="modal-foot">
        <button id="confirmCancelBtn" onclick="closeConfirmModal()">Batal</button>
        <button id="confirmOkBtn" class="solid" onclick="runConfirmModalAction()">Lanjutkan</button>
      </div>
    </div>
  </div>

  <div id="authOverlay" class="auth-mask show">
    <div class="auth-card">
      <div class="auth-brand">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
          <path d="m9 12 2 2 4-4"/>
        </svg>
        <span>whatsapp-guard</span>
      </div>
      <div id="authTitle" style="font-weight:700;font-size:15px;margin-bottom:4px">Memuat...</div>
      <div id="authDesc" class="muted" style="margin-bottom:16px">Memeriksa status akun...</div>
      <form id="authForm" onsubmit="submitAuthForm(event)" style="display:none">
        <div class="auth-field" id="authSetupCodeWrap" style="display:none">
          <label for="authSetupCode">Kode Setup (dari log terminal server)</label>
          <input id="authSetupCode" type="text" class="mono" autocomplete="off" placeholder="Tempel kode setup sekali pakai..." />
        </div>
        <div class="auth-field">
          <label for="authUsername">Username</label>
          <input id="authUsername" type="text" autocomplete="username" placeholder="admin" required />
        </div>
        <div class="auth-field">
          <label for="authPassword">Password</label>
          <input id="authPassword" type="password" autocomplete="current-password" placeholder="Minimal 6 karakter" required />
        </div>
        <div class="auth-field" id="authConfirmWrap" style="display:none">
          <label for="authPasswordConfirm">Konfirmasi Password</label>
          <input id="authPasswordConfirm" type="password" autocomplete="new-password" placeholder="Ulangi password" />
        </div>
        <div id="authError" class="auth-err"></div>
        <button id="authSubmitBtn" type="submit" class="wa" style="width:100%;justify-content:center;padding:8px 12px">Masuk</button>
      </form>
    </div>
  </div>

  <div id="appShell" class="app rail-hidden">
    <aside class="rail">
      <div class="rail-brand">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
          <path d="m9 12 2 2 4-4"/>
        </svg>
        <span>whatsapp-guard</span>
      </div>

      <nav class="rail-nav">
        <button class="nav-item active" data-view="ops" onclick="switchView('ops')">
          <span class="nav-left">
            <svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            Inbox &amp; Monitor
          </span>
          <span id="navChatCount" class="nav-count">0</span>
        </button>
        <button class="nav-item" data-view="sqlite" onclick="switchView('sqlite')">
          <span class="nav-left">
            <svg viewBox="0 0 24 24"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3"/></svg>
            SQLite Data
          </span>
        </button>
        <button class="nav-item" data-view="blast" onclick="switchView('blast')">
          <span class="nav-left">
            <svg viewBox="0 0 24 24"><path d="M22 2L11 13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
            Notif Kontrol
          </span>
        </button>
        <button class="nav-item" data-view="docs" onclick="switchView('docs')">
          <span class="nav-left">
            <svg viewBox="0 0 24 24"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>
            Dokumentasi API
          </span>
        </button>
        <button class="nav-item" data-view="personality" onclick="switchView('personality')">
          <span class="nav-left">
            <svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
            Personality AI
          </span>
        </button>
        <button class="nav-item" data-view="config" onclick="switchView('config')">
          <span class="nav-left">
            <svg viewBox="0 0 24 24"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>
            Konfigurasi
          </span>
        </button>
      </nav>

      <div class="rail-meta">
        <span id="railUser" class="mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">OpenClaw</span>
        <button class="ghost" style="padding:2px 6px;font-size:11px" onclick="logoutAccount(this)">Keluar</button>
      </div>
    </aside>

    <!-- Single compact command bar (no redundant KPI cards) -->
    <header class="cmdbar">
      <div class="cmd-left">
        <button id="toggleRailBtn" class="ghost" style="padding:4px 6px" onclick="toggleLeftRail()" title="Sembunyikan / tampilkan sidebar kiri">
          <svg style="width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:1.8" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/></svg>
        </button>
        <span id="statusDot" class="status-dot"></span>
        <span id="cmdStatus" class="cmd-status">Memuat...</span>
        <span id="cmdPhone" class="cmd-phone"></span>
        <span class="cmd-sep">|</span>
        <span class="cmd-metrics">
          <b id="mPaused">0</b> pause &middot;
          <b id="mSent">0</b> terkirim/jam &middot;
          <b id="mQueue">0</b> antrean
        </span>
      </div>
      <div class="cmd-actions">
        <button id="btnShowQr" class="wa" style="display:none" onclick="openQrModal()">Scan QR</button>
        <button id="btnConnect" class="wa" style="display:none" onclick="connAction('connect', this)">Sambungkan</button>
        <button id="btnReconnect" onclick="connAction('reconnect', this)">Reconnect</button>
        <button id="btnDisconnect" onclick="promptDisconnect()">Putuskan</button>
        <button class="danger" onclick="promptResetQr()">QR Baru</button>
      </div>
    </header>

    <main class="workspace">
      <!-- VIEW 1: LIVE INBOX + HANDOVER + LOGS -->
      <section id="view-ops" class="view active">
        <div id="opsSplit" class="ops-split">
          <div class="ops-main">
            <div class="ops-inbox">
              <div class="thread-list">
                <div class="thread-search">
                  <input id="chatSearchInput" placeholder="Cari pasien / nomor..." oninput="renderChatList()" />
                  <button class="ghost" onclick="loadChatList()" title="Muat ulang">&#8635;</button>
                </div>
                <div id="chatListItems">
                  <div style="padding:14px" class="muted">Memuat percakapan...</div>
                </div>
              </div>

              <div class="thread-view">
                <div class="thread-head">
                  <div style="min-width:0">
                    <div id="activeChatTitle" style="font-weight:650;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Pilih percakapan</div>
                    <div id="activeChatSub" class="muted" style="font-size:11px">Riwayat tersimpan di SQLite</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
                    <div id="activeChatActions" style="display:none;gap:6px">
                      <button onclick="markActiveChatUnread(this)" title="Tandai chat belum dibaca di WA petugas">Unread</button>
                      <button onclick="pauseActiveChat(false, this)">Pause 60m</button>
                      <button class="wa" onclick="resumeActiveChat(this)">Resume Bot</button>
                      <button onclick="downloadExport('csv', activeChatJid)">CSV</button>
                    </div>
                    <button id="toggleSideBtn" onclick="toggleOpsSide()" title="Sembunyikan/tampilkan panel Handover & Log">
                      <svg style="width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.8" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="15" y1="3" x2="15" y2="21"/></svg>
                      <span id="toggleSideLabel">Sembunyikan Panel</span>
                    </button>
                  </div>
                </div>

                <div id="chatMessagesPane" class="thread-msgs">
                  <div class="muted" style="margin:auto">Pilih chat di sebelah kiri untuk melihat isi percakapan.</div>
                </div>

                <div class="composer">
                  <input id="testSendTo" class="to-input" placeholder="Nomor / JID..." />
                  <textarea id="testSendText" class="text-input" rows="1" placeholder="Tulis pesan... (Enter untuk kirim, Shift+Enter baris baru)" onkeydown="handleComposerKeydown(event)" oninput="autoResizeComposer(this)"></textarea>
                  <div class="composer-actions">
                    <label class="toggle" title="Abaikan status pause handover" style="font-size:12px;white-space:nowrap">
                      <input id="testBypassHandover" type="checkbox" /> Paksa
                    </label>
                    <button id="btnSendMsg" class="solid send-btn" onclick="sendTestMessage(this)">Kirim</button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <aside class="ops-side">
            <div class="handover-box">
              <div class="pane-bar">
                <span class="pane-title">Handover Aktif</span>
                <span id="hoCountLabel" class="muted">0 chat</span>
              </div>
              <div class="ho-form">
                <input id="pauseTarget" placeholder="Pause nomor / JID..." onkeydown="if(event.key==='Enter') pauseChat(false)" />
                <button onclick="pauseChat(false, this)">60m</button>
                <button class="danger" onclick="pauseChat(true, this)">Permanen</button>
              </div>
              <div id="pausedList" class="ho-list">
                <div style="padding:12px" class="muted">Semua chat sedang dijawab bot.</div>
              </div>
            </div>

            <div class="log-box">
              <div class="pane-bar sub">
                <span class="pane-title">Activity Log</span>
                <button class="ghost" onclick="refreshAll()" style="padding:2px 6px;font-size:11px">Refresh</button>
              </div>
              <div id="logList" class="log-stream">
                <div class="muted">Menunggu aktivitas...</div>
              </div>
            </div>
          </aside>
        </div>
      </section>

      <!-- VIEW 2: SQLITE STUDIO -->
      <section id="view-sqlite" class="view">
        <div class="db-toolbar">
          <div class="db-table-tabs">
            <button id="tabTableMessages" class="db-table-tab active" onclick="switchDbTable('chat_messages')">chat_messages</button>
            <button id="tabTableLogs" class="db-table-tab" onclick="switchDbTable('activity_logs')">activity_logs</button>
          </div>
          <input id="dbFilterSearch" placeholder="Cari isi pesan..." oninput="scheduleDbFilter()" onkeydown="if(event.key==='Enter') loadDbPage('reset')" />
          <input id="dbFilterPhone" placeholder="Filter nomor..." style="width:140px" oninput="scheduleDbFilter()" onkeydown="if(event.key==='Enter') loadDbPage('reset')" />
          <select id="dbFilterDir" onchange="loadDbPage('reset')">
            <option value="">Semua arah</option>
            <option value="inbound">inbound</option>
            <option value="outbound_bot">outbound_bot</option>
            <option value="outbound_staff">outbound_staff</option>
          </select>
          <select id="dbFilterLevel" style="width:130px;display:none" onchange="loadDbPage('reset')">
            <option value="">Semua level</option>
            <option value="info">info</option>
            <option value="warn">warn</option>
            <option value="error">error</option>
          </select>
          <select id="dbPageSize" style="width:104px" onchange="changeDbLimit()">
            <option value="25">25 / hal</option>
            <option value="50" selected>50 / hal</option>
            <option value="100">100 / hal</option>
            <option value="200">200 / hal</option>
          </select>
          <button onclick="resetDbFilters()">Reset</button>
          <span class="db-spacer"></span>
          <button onclick="toggleSqlDrawer()">Ringkasan</button>
          <button id="btnExportCsv" onclick="downloadExport('csv')">Export CSV</button>
          <button id="btnExportJson" onclick="downloadExport('json')">Export JSON</button>
        </div>

        <div class="db-meta-strip">
          <span id="dbPath">-</span>
          <span id="dbSummary">-</span>
        </div>

        <div class="db-grid-wrap" id="dbGridWrap">
          <div class="db-table-frame">
            <table class="grid">
              <thead id="dbTableHead">
                <tr>
                  <th class="num" style="width:68px">id</th>
                  <th style="width:142px">created_at</th>
                  <th style="width:195px">chat_jid</th>
                  <th style="width:136px">direction</th>
                  <th style="width:130px">sender</th>
                  <th class="num" style="width:86px">tokens</th>
                  <th>text (klik baris untuk detail)</th>
                </tr>
              </thead>
              <tbody id="dbTableBody" onclick="handleDbRowClick(event)">
                <tr><td colspan="7" class="muted">Memuat tabel chat_messages...</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div id="rowInspector" class="row-inspector">
          <div class="row-inspector-head">
            <span id="rowInspectorTitle" class="mono" style="font-weight:600">Detail Baris</span>
            <div style="display:flex;gap:6px">
              <button onclick="copySelectedRowText()">Salin Teks</button>
              <button class="wa" onclick="openSelectedRowInInbox()">Buka di Inbox</button>
              <button class="ghost" onclick="closeRowInspector()">Tutup</button>
            </div>
          </div>
          <div class="row-inspector-body">
            <div id="rowInspectorMeta" class="row-kv"></div>
            <div id="rowInspectorText" class="row-text-full"></div>
          </div>
        </div>

        <div id="sqlDrawer" class="db-sql-drawer">
          <div class="db-sql-head">
            <span class="pane-title">Ringkasan &amp; Inspeksi Cepat</span>
            <div style="display:flex;gap:6px;align-items:center">
              <select id="sqlPresetSelect" style="width:225px">
                <option value="recent_logs">Log Aktivitas Plugin (activity_logs)</option>
                <option value="error_logs">Log Error &amp; Warning Plugin</option>
                <option value="top_chats">Chat Teraktif (Top Chats)</option>
                <option value="direction_summary">Ringkasan Arah Pesan</option>
                <option value="handover_triggers">Riwayat Trigger Handover</option>
                <option value="recent_messages">25 Pesan Terbaru</option>
              </select>
              <button class="solid" onclick="runSqlQuery(this)">Tampilkan</button>
              <button class="ghost" onclick="toggleSqlDrawer()">Tutup</button>
            </div>
          </div>
          <div class="db-sql-body">
            <div id="sqlQueryError" class="muted" style="color:var(--danger);margin-bottom:6px"></div>
            <div id="sqlQueryResultWrap" style="display:none;overflow:auto;max-height:200px;border:1px solid var(--line);background:#fff">
              <table class="grid">
                <thead id="sqlResultHead"></thead>
                <tbody id="sqlResultBody"></tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="db-footer">
          <span id="dbPageInfo" class="mono">-</span>
          <div style="display:flex;gap:6px">
            <button id="dbFirstBtn" onclick="loadDbPage('reset')">Terbaru</button>
            <button id="dbPrevBtn" onclick="loadDbPage('prev')">Sebelumnya</button>
            <button id="dbNextBtn" onclick="loadDbPage('next')">Berikutnya</button>
          </div>
        </div>
      </section>

      <!-- VIEW: NOTIF KONTROL / BLAST MONITOR -->
      <section id="view-blast" class="view">
        <div class="db-toolbar">
          <strong style="font-size:13px">Antrean Notif Kontrol (API Push)</strong>
          <span id="blastQuotaInfo" class="muted mono" style="font-size:11.5px">Memuat kuota...</span>
          <span class="db-spacer"></span>
          <button class="wa" onclick="switchView('docs')">Dokumentasi API</button>
          <button onclick="loadBlastJobs(this)">Refresh</button>
        </div>

        <div style="flex:1;min-height:0;display:grid;grid-template-columns:360px minmax(0,1fr)">
          <div style="border-right:1px solid var(--line);display:flex;flex-direction:column;min-height:0;background:var(--surface)">
            <div class="pane-bar">
              <span class="pane-title">Riwayat Job Blast</span>
              <span id="blastJobCount" class="mono muted">0</span>
            </div>
            <div id="blastJobList" style="flex:1;min-height:0;overflow-y:auto">
              <div class="muted" style="padding:18px;font-size:12px">Belum ada job notif kontrol. Kirim request POST /api/blast dari sistem Anda (klik Dokumentasi API untuk contoh Go, TS, Python, cURL).</div>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;min-height:0;background:var(--bg)">
            <div class="pane-bar">
              <span id="blastDetailTitle" class="pane-title">Detail Penerima</span>
              <div id="blastDetailActions" style="display:flex;gap:6px"></div>
            </div>
            <div style="flex:1;min-height:0;overflow:auto;background:var(--surface)">
              <table class="grid" style="width:100%">
                <thead>
                  <tr>
                    <th class="num" style="width:48px">#</th>
                    <th style="width:155px">Nomor</th>
                    <th style="width:96px">Status</th>
                    <th>Pesan</th>
                    <th style="width:165px">Catatan</th>
                  </tr>
                </thead>
                <tbody id="blastRecipientsBody">
                  <tr><td colspan="5" class="muted" style="padding:18px">Pilih job di sebelah kiri untuk melihat status per pasien.</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <!-- VIEW: DOKUMENTASI INTEGRASI API -->
      <section id="view-docs" class="view">
        <div class="db-toolbar">
          <strong style="font-size:13px">Dokumentasi Integrasi API</strong>
          <span id="apiDocsBaseUrl" class="muted mono" style="font-size:11.5px"></span>
          <span class="db-spacer"></span>
          <button onclick="switchView('blast')">Buka Antrean Notif Kontrol</button>
        </div>

        <div style="flex:1;min-height:0;overflow-y:auto;padding:20px 24px 56px;background:var(--canvas)">
          <div style="width:100%;max-width:100%;display:flex;flex-direction:column;gap:22px">
            <div style="border:1px solid var(--line);border-radius:6px;padding:14px 16px;background:var(--subtle);display:flex;flex-direction:column;gap:8px">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
                <span class="pane-title">Autentikasi &amp; API Token</span>
                <button onclick="switchView('config')">Buka Konfigurasi</button>
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                <input id="apiDocsTokenInput" type="password" readonly class="mono" placeholder="Belum diatur — klik Generate &amp; Simpan Token" style="flex:1;min-width:240px;background:var(--canvas)" />
                <button id="apiDocsToggleTokenBtn" onclick="toggleApiDocsToken()">Tampilkan</button>
                <button class="solid" onclick="copyApiDocsToken()">Copy Token</button>
                <button class="wa" onclick="promptGenerateApiToken(this)">Generate &amp; Simpan Token</button>
              </div>
              <div style="font-size:12.5px;line-height:1.65;color:var(--ink-2)">
                Setiap request dari sistem eksternal (<b>Go</b>, <b>TypeScript / Node.js</b>, <b>Python</b>, <b>cURL</b>, dll) wajib menyertakan header
                <code class="mono" style="background:var(--canvas);padding:1px 6px;border-radius:4px;border:1px solid var(--line)">Authorization: Bearer &lt;TOKEN_API&gt;</code>
                atau
                <code class="mono" style="background:var(--canvas);padding:1px 6px;border-radius:4px;border:1px solid var(--line)">X-WA-Guard-Token: &lt;TOKEN_API&gt;</code>.
              </div>
              <div style="font-size:12px;line-height:1.65;color:var(--muted)">
                Token di atas tersimpan di <code class="mono">webUi.authToken</code> (atau env <code class="mono">WA_GUARD_WEB_TOKEN</code> di VPS) dan harus <b>sama</b> dengan token yang dipakai di kode sistem backend Anda.
                Token ini khusus untuk API <code class="mono">whatsapp-guard</code> (<code class="mono">/api/blast</code>, <code class="mono">/api/send</code>), berbeda dari <code class="mono">openclawGateway.token</code>.
              </div>
            </div>

            <div>
              <div class="pane-title" style="margin-bottom:8px">Daftar Endpoint</div>
              <div style="border:1px solid var(--line);border-radius:6px;overflow-x:auto;background:var(--canvas)">
                <table class="grid" style="width:100%">
                  <thead>
                    <tr>
                      <th style="width:82px">Method</th>
                      <th style="width:230px">Endpoint</th>
                      <th>Fungsi</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td class="mono"><b>POST</b></td><td class="mono">/api/blast</td><td>Antrekan batch notif kontrol (jeda acak 15-35d, dedupe harian, return <code class="mono">202 Accepted</code>)</td></tr>
                    <tr><td class="mono"><b>GET</b></td><td class="mono">/api/blast</td><td>Cek sisa kuota harian &amp; daftar semua job blast</td></tr>
                    <tr><td class="mono"><b>GET</b></td><td class="mono">/api/blast/:id</td><td>Cek status pengiriman detail per pasien dalam 1 job</td></tr>
                    <tr><td class="mono"><b>POST</b></td><td class="mono">/api/blast/:id/cancel</td><td>Batalkan job blast yang sedang berjalan / antre</td></tr>
                    <tr><td class="mono"><b>POST</b></td><td class="mono">/api/send</td><td>Kirim 1 pesan langsung lewat anti-spam guard (<code class="mono">{ to, text, bypassHandoverCheck }</code>)</td></tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px">
                <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                  <span class="pane-title">Contoh Integrasi</span>
                  <div style="display:flex;gap:4px" id="apiDocsLangTabs">
                    <button class="solid" data-lang="go" onclick="switchApiDocsLang('go')">Go</button>
                    <button data-lang="ts" onclick="switchApiDocsLang('ts')">TypeScript</button>
                    <button data-lang="py" onclick="switchApiDocsLang('py')">Python</button>
                    <button data-lang="curl" onclick="switchApiDocsLang('curl')">cURL</button>
                  </div>
                </div>
                <button onclick="copyApiDocsCode()">Copy Kode</button>
              </div>
              <pre id="apiDocsCode" class="mono" style="margin:0;padding:16px 18px;border:1px solid var(--line);border-radius:6px;background:var(--subtle);font-size:12px;line-height:1.55;overflow-x:auto;white-space:pre"></pre>
            </div>

            <div>
              <div class="pane-title" style="margin-bottom:8px">Referensi Parameter POST /api/blast</div>
              <div style="border:1px solid var(--line);border-radius:6px;overflow-x:auto;background:var(--canvas)">
                <table class="grid" style="width:100%">
                  <thead>
                    <tr>
                      <th style="width:170px">Field</th>
                      <th style="width:120px">Default</th>
                      <th>Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td class="mono">recipients</td><td class="mono">wajib</td><td>Array penerima: <code class="mono">{ to, vars }</code> (pakai template) atau <code class="mono">{ to, text }</code> langsung. Maks 300/job.</td></tr>
                    <tr><td class="mono">template</td><td class="mono">""</td><td>Template pesan dengan placeholder variabel <code class="mono">{{nama}}</code>, <code class="mono">{{tanggal}}</code>, <code class="mono">{{dokter}}</code>, dll.</td></tr>
                    <tr><td class="mono">name</td><td class="mono">Notif Kontrol ...</td><td>Nama label job yang tampil di monitor Web UI.</td></tr>
                    <tr><td class="mono">minDelayMs / maxDelayMs</td><td class="mono">15000 / 35000</td><td>Rentang jeda acak antar pesan (ms). Batas bawah aman 5000 ms.</td></tr>
                    <tr><td class="mono">pauseEvery / batchPauseMs</td><td class="mono">20 / 120000</td><td>Jeda istirahat ekstra (2 menit) setiap 20 pesan terkirim.</td></tr>
                    <tr><td class="mono">dedupeSameDay</td><td class="mono">true</td><td>Lewati otomatis jika nomor yang sama sudah menerima notif blast hari ini.</td></tr>
                    <tr><td class="mono">skipIfPaused</td><td class="mono">false</td><td>Jika <code class="mono">true</code>, lewati pasien yang sedang dalam status handover pause.</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- VIEW 3: SETTINGS -->
      <section id="view-config" class="view">
        <div class="settings-shell">
          <div class="settings-toc" id="settingsToc">
            <button class="toc-link active" data-target="sec-general" onclick="scrollToConfigSection('sec-general')">Umum &amp; Nomor</button>
            <button class="toc-link" data-target="sec-group" onclick="scrollToConfigSection('sec-group')">Handler Grup</button>
            <button class="toc-link" data-target="sec-handover" onclick="scrollToConfigSection('sec-handover')">Human Handover</button>
            <button class="toc-link" data-target="sec-antispam" onclick="scrollToConfigSection('sec-antispam')">Anti-Spam &amp; Ban</button>
            <button class="toc-link" data-target="sec-autoreply" onclick="scrollToConfigSection('sec-autoreply')">Auto-Reply &amp; Rules</button>
            <button class="toc-link" data-target="sec-bridge" onclick="scrollToConfigSection('sec-bridge')">OpenClaw &amp; SQLite</button>
          </div>

          <div class="settings-main">
            <div class="settings-bar">
              <span id="configPathInfo" class="muted mono">Memuat konfigurasi...</span>
              <div style="display:flex;gap:6px">
                <button onclick="loadConfig(this)">Reset</button>
                <button id="rawJsonBtn" onclick="toggleRawJson()">Edit JSON</button>
                <button class="wa" onclick="saveConfig(this)">Simpan &amp; Terapkan</button>
              </div>
            </div>

            <div class="settings-scroll" id="settingsScroll" onscroll="syncSettingsToc()">
              <div id="configFormWrap" class="settings-col">
              <div id="sec-general" class="sec-head">Umum &amp; Filter Nomor</div>
              <div class="set-row">
                <div><div class="set-label">Aktifkan Akun</div><div class="set-hint">Jalankan client WhatsApp saat startup</div></div>
                <label class="toggle"><input type="checkbox" id="cfg_enabled" /> Aktif</label>
              </div>
              <div class="set-row">
                <div><div class="set-label">Abaikan Status WA</div><div class="set-hint">Lewati broadcast status@broadcast</div></div>
                <label class="toggle"><input type="checkbox" id="cfg_ignoreStatus" /> Abaikan</label>
              </div>
              <div class="set-row">
                <div><div class="set-label">Izinkan Self-Chat</div><div class="set-hint">Balas chat ke nomor sendiri untuk testing</div></div>
                <label class="toggle"><input type="checkbox" id="cfg_allowSelfChat" /> Izinkan</label>
              </div>
              <div class="set-row">
                <div class="set-label">Folder Sesi (authDir)</div>
                <input id="cfg_authDir" type="text" class="mono" />
              </div>
              <div class="set-row">
                <div class="set-label">File State Handover</div>
                <input id="cfg_stateFile" type="text" class="mono" />
              </div>
              <div class="set-row">
                <div><div class="set-label">Whitelist (allowFrom)</div><div class="set-hint">Kosong = semua nomor diizinkan</div></div>
                <input id="cfg_allowFrom" type="text" placeholder="0812..., 6281..." />
              </div>
              <div class="set-row">
                <div class="set-label">Blacklist (blockFrom)</div>
                <input id="cfg_blockFrom" type="text" placeholder="Pisahkan koma" />
              </div>

              <div id="sec-group" class="sec-head">Handler Grup (@tag)</div>
              <div class="set-row">
                <div class="set-label">Aktifkan Grup</div>
                <label class="toggle"><input type="checkbox" id="cfg_group_enabled" /> Layani pesan grup</label>
              </div>
              <div class="set-row">
                <div><div class="set-label">Wajib @mention</div><div class="set-hint">Hanya balas jika nomor bot di-tag</div></div>
                <label class="toggle"><input type="checkbox" id="cfg_group_requireMention" /> Wajib di-tag</label>
              </div>
              <div class="set-row">
                <div class="set-label">Balas Saat Quote Bot</div>
                <label class="toggle"><input type="checkbox" id="cfg_group_replyOnQuoteBot" /> Aktif</label>
              </div>
              <div class="set-row">
                <div class="set-label">Quote Pesan Pengirim</div>
                <label class="toggle"><input type="checkbox" id="cfg_group_quoteReply" /> Aktif</label>
              </div>
              <div class="set-row">
                <div class="set-label">Nomor Trigger Tambahan</div>
                <input id="cfg_group_triggerPhones" type="text" placeholder="Pisahkan koma" />
              </div>
              <div class="set-row">
                <div class="set-label">Allowed / Blocked Groups</div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                  <input id="cfg_group_allowed" type="text" placeholder="Allowed JID..." />
                  <input id="cfg_group_blocked" type="text" placeholder="Blocked JID..." />
                </div>
              </div>

              <div id="sec-handover" class="sec-head">Human Handover</div>
              <div class="set-row">
                <div><div class="set-label">Handover Otomatis</div><div class="set-hint">Stop bot saat petugas membalas manual</div></div>
                <label class="toggle"><input type="checkbox" id="cfg_ho_enabled" /> Aktif</label>
              </div>
              <div class="set-row">
                <div><div class="set-label">Auto-Resume Pelanggan</div><div class="set-hint">Bot nyala lagi saat pelanggan chat baru</div></div>
                <label class="toggle"><input type="checkbox" id="cfg_ho_resumeOnCustomer" /> Aktif</label>
              </div>
              <div class="set-row">
                <div class="set-label">Pause / Min Diam (menit)</div>
                <div style="display:grid;grid-template-columns:1fr 1fr 110px;gap:8px">
                  <input id="cfg_ho_pauseMin" type="number" title="Durasi pause (menit)" />
                  <input id="cfg_ho_silenceMin" type="number" title="Min petugas diam (menit)" />
                  <input id="cfg_ho_prefix" type="text" class="mono" title="Prefix perintah" />
                </div>
              </div>
              <div class="set-row">
                <div><div class="set-label">Nomor WA Petugas</div><div class="set-hint">Untuk deteksi handover di grup</div></div>
                <input id="cfg_ho_staffPhones" type="text" placeholder="0812..., 0856..." />
              </div>
              <div class="set-row">
                <div><div class="set-label">Nomor Notifikasi Eskalasi</div><div class="set-hint">Dikirimi WA otomatis saat AI eskalasi pasien ke petugas</div></div>
                <input id="cfg_ho_notifyPhones" type="text" placeholder="085232738966, ..." />
              </div>
              <div class="set-row">
                <div><div class="set-label">Tandai Unread saat Eskalasi</div><div class="set-hint">Munculkan titik hijau belum dibaca di WA petugas</div></div>
                <label class="toggle"><input type="checkbox" id="cfg_ho_markUnread" /> Aktif</label>
              </div>

              <div id="sec-antispam" class="sec-head">Anti-Spam &amp; Anti-Ban</div>
              <div class="set-row">
                <div class="set-label">Perilaku Natural</div>
                <div style="display:flex;gap:18px;flex-wrap:wrap">
                  <label class="toggle"><input type="checkbox" id="cfg_as_typing" /> Simulasi mengetik</label>
                  <label class="toggle"><input type="checkbox" id="cfg_as_read" /> Read receipt</label>
                </div>
              </div>
              <div class="set-row">
                <div><div class="set-label">Debounce / Delay (ms)</div><div class="set-hint">Debounce, Min delay, Max delay</div></div>
                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
                  <input id="cfg_as_debounce" type="number" />
                  <input id="cfg_as_minDelay" type="number" />
                  <input id="cfg_as_maxDelay" type="number" />
                </div>
              </div>
              <div class="set-row">
                <div><div class="set-label">Rate Limit &amp; Flood</div><div class="set-hint">Max in/m, Flood mute (m), Global/m</div></div>
                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
                  <input id="cfg_as_maxIn" type="number" />
                  <input id="cfg_as_floodMute" type="number" />
                  <input id="cfg_as_maxGlobalMin" type="number" />
                </div>
              </div>

              <div id="sec-autoreply" class="sec-head" style="display:flex;justify-content:space-between;align-items:center">
                <span>Auto-Reply &amp; Keyword Rules</span>
                <button onclick="addRuleRow()">+ Tambah Rule</button>
              </div>
              <div class="set-row">
                <div class="set-label">Mode Balasan</div>
                <div style="display:flex;gap:16px;flex-wrap:wrap">
                  <label class="toggle"><input type="checkbox" id="cfg_ar_enabled" /> Auto-Reply</label>
                  <label class="toggle"><input type="checkbox" id="cfg_ar_useAgent" /> OpenClaw Agent</label>
                  <label class="toggle"><input type="checkbox" id="cfg_ar_preferAgent" /> Prioritaskan Agent</label>
                </div>
              </div>
              <div class="set-row top">
                <div class="set-label">Pesan Fallback</div>
                <textarea id="cfg_ar_fallback" rows="2"></textarea>
              </div>
              <div style="margin-top:12px" id="rulesContainer"></div>

              <div id="sec-bridge" class="sec-head">OpenClaw Gateway &amp; SQLite</div>
              <div class="set-row">
                <div class="set-label">HTTP Bridge Gateway</div>
                <label class="toggle"><input type="checkbox" id="cfg_oc_enabled" /> Aktifkan bridge ke VPS/URL OpenClaw</label>
              </div>
              <div class="set-row">
                <div class="set-label">Gateway URL &amp; Token</div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                  <input id="cfg_oc_url" type="text" placeholder="http://127.0.0.1:18789" />
                  <input id="cfg_oc_token" type="password" placeholder="Token" />
                </div>
              </div>
              <div class="set-row">
                <div class="set-label">Agent ID &amp; Model</div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                  <input id="cfg_oc_agentId" type="text" placeholder="cs" />
                  <input id="cfg_oc_model" type="text" placeholder="openclaw" />
                </div>
              </div>
              <div class="set-row">
                <div><div class="set-label">Admin Agent &amp; Nomor/LID Admin</div><div class="set-hint">Khusus DM dari nomor/LID ini masuk ke Admin Agent (mis. main); pasien lain tetap ke cs</div></div>
                <div style="display:grid;grid-template-columns:120px 1fr;gap:8px">
                  <input id="cfg_oc_adminAgentId" type="text" class="mono" placeholder="main" />
                  <input id="cfg_oc_adminPhones" type="text" class="mono" placeholder="0812..., 9054428639370" />
                </div>
              </div>
              <div class="set-row top">
                <div class="set-label">System Prompt</div>
                <textarea id="cfg_oc_prompt" rows="2"></textarea>
              </div>
              <div class="set-row">
                <div class="set-label">Penyimpanan SQLite</div>
                <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
                  <label class="toggle"><input type="checkbox" id="cfg_cs_enabled" /> Aktif</label>
                  <label class="toggle"><input type="checkbox" id="cfg_cs_jsonl" /> Mirror JSONL</label>
                </div>
              </div>
              <div class="set-row">
                <div class="set-label">Path File SQLite</div>
                <input id="cfg_cs_path" type="text" class="mono" />
              </div>
              <div class="set-row">
                <div><div class="set-label">Workspace Dir CS &amp; Admin</div><div class="set-hint">Kiri: CS (/root/.openclaw/workspace-cs), Kanan: Admin/main (kosong = ~/.openclaw/workspace)</div></div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                  <input id="cfg_web_workspaceDir" type="text" class="mono" placeholder="/root/.openclaw/workspace-cs" />
                  <input id="cfg_web_adminWorkspaceDir" type="text" class="mono" placeholder="/root/.openclaw/workspace" />
                </div>
              </div>
            </div>

            <div id="configRawWrap" class="settings-raw-wrap">
              <textarea id="rawConfigTextarea"></textarea>
            </div>
            </div>
          </div>
        </div>
      </section>
      <!-- VIEW 4: PERSONALITY AI -->
      <section id="view-personality" class="view">
        <div class="persona-shell">
          <div class="persona-list">
            <div class="persona-scope-bar">
              <button id="personaScopeCs" class="persona-scope-btn active" onclick="switchPersonaScope('cs')">CS Agent</button>
              <button id="personaScopeAdmin" class="persona-scope-btn" onclick="switchPersonaScope('admin')">Admin (main)</button>
            </div>
            <div id="personaWorkspaceDir" class="persona-dir">Memuat workspace...</div>
            <div id="personaFileList"></div>
          </div>
          <div class="persona-editor-pane">
            <div class="persona-editor-bar">
              <div style="min-width:0">
                <div id="personaActiveName" class="mono" style="font-weight:700;font-size:13.5px">SOUL.md</div>
                <div id="personaActiveDesc" class="muted">Kepribadian dan aturan perilaku AI agent</div>
              </div>
              <div style="display:flex;gap:6px;align-items:center">
                <span id="personaMetaInfo" class="muted mono" style="font-size:11px"></span>
                <button onclick="openPersonalityFile(activePersonaFile, this)">Muat Ulang</button>
                <button id="personaSaveBtn" class="wa" onclick="savePersonalityFile(this)">Simpan File</button>
              </div>
            </div>
            <div class="persona-editor-wrap">
              <textarea id="personaEditor" class="persona-textarea" placeholder="Tulis instruksi personality / SOP agent dalam format Markdown..." onkeydown="if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();savePersonalityFile(document.getElementById('personaSaveBtn'));}"></textarea>
            </div>
          </div>
        </div>
      </section>
    </main>
  </div>

  <div id="toast" class="toast"></div>

  <script>
    const AUTH_REQUIRED = ${authFlag};
    let authMode = 'login';
    let currentUser = null;
    let currentConfig = null;
    let rawJsonMode = false;
    let cachedChats = [];
    let activeChatJid = '';
    let lastKnownTotalMessages = -1;
    let activeChatLastMsgKey = '';
    let activePersonaScope = 'cs';
    let activePersonaFile = 'SOUL.md';
    let personaFilesCache = [];
    let dbActiveTable = 'chat_messages';
    let dbLimit = 50;
    let dbPageNum = 1;
    let dbNextCursor = null;
    let dbPrevCursor = null;
    let dbCursorStack = [];
    let dbRowsCache = [];
    let selectedRow = null;
    let dbAbortCtrl = null;
    let dbFilterTimer = null;

    function escHtml(v) {
      return String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function fmtPhone(p) {
      if (!p) return '';
      if (p.startsWith('62') && p.length >= 10) {
        return '+62 ' + p.slice(2, 5) + '-' + p.slice(5, 9) + '-' + p.slice(9);
      }
      return p;
    }

    function fmtTime(ms) {
      if (!ms) return '-';
      return new Date(ms).toLocaleString('id-ID', {
        day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
      });
    }

    function fmtNum(n) {
      return Number(n || 0).toLocaleString('id-ID');
    }

    function fmtBytes(b) {
      if (!b) return '0 B';
      if (b < 1024) return b + ' B';
      if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
      return (b / (1024 * 1024)).toFixed(2) + ' MB';
    }

    function stateLabel(s) {
      if (s === 'connected') return 'Terhubung';
      if (s === 'qr') return 'Menunggu Scan QR';
      if (s === 'connecting') return 'Menyambungkan...';
      if (s === 'logged_out') return 'Logged Out';
      return 'Terputus';
    }

    function showToast(msg, isError = false) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.className = 'toast' + (isError ? ' error' : '');
      el.style.display = 'block';
      clearTimeout(window.__toastTimer);
      window.__toastTimer = setTimeout(() => { el.style.display = 'none'; }, 3000);
    }

    let modalOnConfirm = null;
    let qrModalDismissed = false;

    function openQrModal() {
      qrModalDismissed = false;
      document.getElementById('qrModal').classList.add('show');
    }

    function closeQrModal() {
      qrModalDismissed = true;
      document.getElementById('qrModal').classList.remove('show');
    }

    function openConfirmModal(opts) {
      document.getElementById('confirmModalTitle').textContent = opts.title || 'Konfirmasi';
      document.getElementById('confirmModalBody').textContent = opts.body || '';
      const okBtn = document.getElementById('confirmOkBtn');
      okBtn.textContent = opts.confirmText || 'Lanjutkan';
      okBtn.className = opts.danger ? 'danger' : 'solid';
      modalOnConfirm = opts.onConfirm || null;
      document.getElementById('confirmModal').classList.add('show');
    }

    function closeConfirmModal() {
      modalOnConfirm = null;
      document.getElementById('confirmModal').classList.remove('show');
    }

    async function runConfirmModalAction() {
      const fn = modalOnConfirm;
      const okBtn = document.getElementById('confirmOkBtn');
      if (!fn) return closeConfirmModal();
      await withBtnLoading(okBtn, async () => {
        await fn();
      });
      closeConfirmModal();
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (document.getElementById('confirmModal').classList.contains('show')) {
          closeConfirmModal();
        } else if (document.getElementById('qrModal').classList.contains('show')) {
          closeQrModal();
        }
      }
    });

    function promptDisconnect() {
      openConfirmModal({
        title: 'Putuskan Koneksi WhatsApp',
        body: 'Bot akan berhenti membalas pesan sampai Anda menekan Sambungkan lagi. Sesi login tetap tersimpan.',
        confirmText: 'Putuskan',
        danger: true,
        onConfirm: () => connAction('disconnect'),
      });
    }

    function promptResetQr() {
      openConfirmModal({
        title: 'Reset Sesi & Buat QR Baru',
        body: 'Sesi WhatsApp yang sedang tertaut (authDir) akan dihapus dan QR pairing baru akan dibuat.',
        confirmText: 'Hapus Sesi & Buat QR',
        danger: true,
        onConfirm: async () => {
          qrModalDismissed = false;
          await connAction('logout');
          openQrModal();
        },
      });
    }

    async function withBtnLoading(btn, fn) {
      if (!btn) return fn();
      if (btn.classList.contains('loading')) return;
      const origHtml = btn.innerHTML;
      btn.classList.add('loading');
      btn.disabled = true;
      btn.innerHTML = '<span class="btn-spin"></span>' + origHtml;
      try {
        return await fn();
      } finally {
        btn.classList.remove('loading');
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }

    let tocLockUntil = 0;

    function setActiveToc(targetId) {
      document.querySelectorAll('#settingsToc .toc-link').forEach(el => {
        el.classList.toggle('active', el.getAttribute('data-target') === targetId);
      });
    }

    function scrollToConfigSection(id) {
      if (rawJsonMode) toggleRawJson();
      const scroller = document.getElementById('settingsScroll');
      const target = document.getElementById(id);
      if (!scroller || !target) return;
      const top = id === 'sec-general' ? 0 : Math.max(0, target.offsetTop - 16);
      tocLockUntil = Date.now() + 700;
      setActiveToc(id);
      scroller.scrollTo({ top, behavior: 'smooth' });
    }

    function syncSettingsToc() {
      if (rawJsonMode || Date.now() < tocLockUntil) return;
      const scroller = document.getElementById('settingsScroll');
      if (!scroller) return;
      const sections = ['sec-general', 'sec-group', 'sec-handover', 'sec-antispam', 'sec-autoreply', 'sec-bridge'];
      const pos = scroller.scrollTop + 28;
      let current = sections[0];
      for (const id of sections) {
        const el = document.getElementById(id);
        if (el && el.offsetTop <= pos) current = id;
      }
      setActiveToc(current);
    }

    async function apiFetch(path, opts = {}) {
      const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
      const res = await fetch(path, Object.assign({ credentials: 'same-origin' }, opts, { headers }));
      if (res.status === 401 && !path.startsWith('/api/auth/')) {
        const body = await res.json().catch(() => ({}));
        showAuthScreen(Boolean(body.needsSetup));
        throw new Error('Unauthorized');
      }
      const data = await res.json();
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || ('HTTP ' + res.status));
      }
      return data;
    }

    function showAuthScreen(needsSetup) {
      authMode = needsSetup ? 'setup' : 'login';
      document.getElementById('authTitle').textContent = needsSetup ? 'Buat Akun Admin' : 'Masuk ke Panel';
      document.getElementById('authDesc').textContent = needsSetup
        ? 'Masukkan Kode Setup sekali pakai dari log terminal server, lalu buat username & password admin.'
        : 'Masukkan username dan password akun admin Anda.';
      document.getElementById('authSetupCodeWrap').style.display = needsSetup ? 'block' : 'none';
      document.getElementById('authSetupCode').required = needsSetup;
      document.getElementById('authConfirmWrap').style.display = needsSetup ? 'block' : 'none';
      document.getElementById('authPasswordConfirm').required = needsSetup;
      document.getElementById('authPassword').autocomplete = needsSetup ? 'new-password' : 'current-password';
      document.getElementById('authSubmitBtn').textContent = needsSetup ? 'Buat Akun & Masuk' : 'Masuk';
      document.getElementById('authError').textContent = '';
      document.getElementById('authForm').style.display = 'block';
      document.getElementById('authOverlay').classList.add('show');
      setTimeout(() => document.getElementById(needsSetup ? 'authSetupCode' : 'authUsername').focus(), 40);
    }

    async function submitAuthForm(ev) {
      ev.preventDefault();
      const btn = document.getElementById('authSubmitBtn');
      const errEl = document.getElementById('authError');
      errEl.textContent = '';
      const username = document.getElementById('authUsername').value.trim();
      const password = document.getElementById('authPassword').value;
      const setupCode = document.getElementById('authSetupCode').value.trim();
      if (authMode === 'setup') {
        const confirmPw = document.getElementById('authPasswordConfirm').value;
        if (password !== confirmPw) {
          errEl.textContent = 'Konfirmasi password tidak cocok.';
          return;
        }
      }
      await withBtnLoading(btn, async () => {
        try {
          const endpoint = authMode === 'setup' ? '/api/auth/setup' : '/api/auth/login';
          const payload = authMode === 'setup'
            ? { setupCode, username, password }
            : { username, password };
          const res = await apiFetch(endpoint, {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          currentUser = res.username;
          document.getElementById('railUser').textContent = currentUser || 'admin';
          document.getElementById('authSetupCode').value = '';
          document.getElementById('authPassword').value = '';
          document.getElementById('authPasswordConfirm').value = '';
          document.getElementById('authOverlay').classList.remove('show');
          showToast(authMode === 'setup' ? 'Akun admin berhasil dibuat' : 'Login berhasil');
          await initAll();
        } catch (e) {
          errEl.textContent = e.message;
        }
      });
    }

    async function logoutAccount(btn) {
      await withBtnLoading(btn, async () => {
        try {
          await apiFetch('/api/auth/logout', { method: 'POST' });
        } catch { /* ignore */ }
        currentUser = null;
        if (window.__pollTimer) {
          clearInterval(window.__pollTimer);
          window.__pollTimer = null;
        }
        showAuthScreen(false);
      });
    }

    function switchView(name) {
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
      document.getElementById('view-' + name).classList.add('active');
      document.querySelector('.nav-item[data-view="' + name + '"]').classList.add('active');
      if (name === 'ops') { refreshAll(); loadChatList(); }
      if (name === 'sqlite') { loadDbStats(); loadDbPage('reset'); }
      if (name === 'blast') { loadBlastJobs(); }
      if (name === 'docs') { renderApiDocsPage(); }
      if (name === 'personality') { loadPersonalityFiles(); }
      if (name === 'config') loadConfig();
    }

    async function refreshAll() {
      try {
        const [stRes, qrRes, hoRes, logRes] = await Promise.all([
          apiFetch('/api/status'),
          apiFetch('/api/qr'),
          apiFetch('/api/handover'),
          apiFetch('/api/logs?limit=100'),
        ]);
        const st = stRes.status;
        const db = stRes.dbStats;

        document.getElementById('statusDot').className = 'status-dot ' + (st.connectionState || 'disconnected');
        const cmdSt = document.getElementById('cmdStatus');
        cmdSt.className = 'cmd-status ' + (st.connectionState || 'disconnected');
        cmdSt.textContent = stateLabel(st.connectionState);
        document.getElementById('cmdPhone').textContent = st.botPhone ? fmtPhone(st.botPhone) : '';
        document.getElementById('mPaused').textContent = st.pausedCount;
        document.getElementById('mSent').textContent = st.antiSpam?.globalSentLastHour ?? 0;
        document.getElementById('mQueue').textContent = st.antiSpam?.queueLength ?? 0;
        document.getElementById('navChatCount').textContent = db.totalChats;

        if (lastKnownTotalMessages !== -1 && db.totalMessages !== lastKnownTotalMessages) {
          lastKnownTotalMessages = db.totalMessages;
          void loadChatList(true);
          if (activeChatJid) {
            void openChat(activeChatJid, true);
          }
          if (document.getElementById('view-sqlite').classList.contains('active')) {
            void loadDbStats();
            if (dbPageNum === 1) void loadDbPage('reset');
          }
        } else if (lastKnownTotalMessages === -1) {
          lastKnownTotalMessages = db.totalMessages;
        }

        const isDisconnected = st.connectionState === 'disconnected' || st.connectionState === 'logged_out';
        document.getElementById('btnShowQr').style.display = (!st.connected && qrRes.qrSvg) ? 'inline-flex' : 'none';
        document.getElementById('btnConnect').style.display = isDisconnected ? 'inline-flex' : 'none';
        document.getElementById('btnDisconnect').style.display = isDisconnected ? 'none' : 'inline-flex';
        document.getElementById('btnReconnect').style.display = isDisconnected ? 'none' : 'inline-flex';

        const qrModal = document.getElementById('qrModal');
        const qrWrap = document.getElementById('qrSvgWrap');
        document.getElementById('connError').textContent = qrRes.lastError || '';
        if (qrRes.connected) {
          qrModal.classList.remove('show');
          qrModalDismissed = false;
        } else if (qrRes.qrSvg) {
          qrWrap.innerHTML = qrRes.qrSvg;
          if (!qrModalDismissed) {
            qrModal.classList.add('show');
          }
        } else if (st.connectionState === 'connecting') {
          qrWrap.innerHTML = '<div class="muted" style="display:flex;align-items:center;gap:8px"><span class="btn-spin"></span>Menyiapkan QR...</div>';
        } else {
          qrModal.classList.remove('show');
        }

        document.getElementById('hoCountLabel').textContent = hoRes.pausedChats.length + ' chat';
        const hoEl = document.getElementById('pausedList');
        if (!hoRes.pausedChats.length) {
          hoEl.innerHTML = '<div style="padding:12px" class="muted">Semua chat sedang dijawab bot.</div>';
        } else {
          hoEl.innerHTML = hoRes.pausedChats.map(p =>
            '<div class="ho-row">' +
              '<div style="min-width:0">' +
                '<div class="ho-jid">' + escHtml(p.jid.split('@')[0]) + '</div>' +
                '<div class="ho-sub">' + escHtml(p.reason) + ' &middot; ' + (p.resumeAt ? escHtml(fmtTime(p.resumeAt)) : 'Permanen') + '</div>' +
              '</div>' +
              '<button class="wa" onclick="resumeChat(\\'' + escHtml(p.jid) + '\\', this)">Resume</button>' +
            '</div>'
          ).join('');
        }

        const logEl = document.getElementById('logList');
        if (!logRes.logs.length) {
          logEl.innerHTML = '<div class="muted">Belum ada aktivitas.</div>';
        } else {
          logEl.innerHTML = logRes.logs.map(l =>
            '<div class="log-line log-' + escHtml(l.level) + '">' +
              '<span class="log-t">' + new Date(l.timestamp).toLocaleTimeString('id-ID') + '</span>' +
              '<span>' + escHtml(l.message) + '</span>' +
              (l.meta ? ' <span class="muted">' + escHtml(JSON.stringify(l.meta)) + '</span>' : '') +
            '</div>'
          ).join('');
        }
      } catch (err) {
        if (err.message !== 'Unauthorized') console.error(err);
      }
      if (document.getElementById('view-blast')?.classList.contains('active')) {
        void loadBlastJobs();
      }
    }

    async function connAction(action, btn) {
      return withBtnLoading(btn, async () => {
        try {
          await apiFetch('/api/connection/' + action, { method: 'POST' });
          const labels = {
            connect: 'Menyambungkan WhatsApp...',
            disconnect: 'Koneksi WhatsApp diputus',
            reconnect: 'Menyambungkan ulang...',
            logout: 'Sesi direset, menunggu QR baru...',
          };
          showToast(labels[action] || ('Perintah ' + action + ' dijalankan'));
          await refreshAll();
          setTimeout(refreshAll, 1200);
        } catch (e) { showToast(e.message, true); }
      });
    }

    async function markActiveChatUnread(btn) {
      if (!activeChatJid) return;
      return withBtnLoading(btn, async () => {
        try {
          await apiFetch('/api/chats/unread', { method: 'POST', body: JSON.stringify({ to: activeChatJid }) });
          showToast('Chat ditandai belum dibaca (unread) di WhatsApp');
        } catch (e) { showToast(e.message, true); }
      });
    }

    async function pauseChat(permanent, btn) {
      const to = document.getElementById('pauseTarget').value.trim();
      if (!to) return showToast('Masukkan nomor/JID', true);
      return withBtnLoading(btn, async () => {
        try {
          await apiFetch('/api/handover/pause', { method: 'POST', body: JSON.stringify({ to, permanent }) });
          document.getElementById('pauseTarget').value = '';
          showToast('Bot di-pause untuk ' + to);
          await refreshAll();
        } catch (e) { showToast(e.message, true); }
      });
    }

    async function resumeChat(to, btn) {
      return withBtnLoading(btn, async () => {
        try {
          await apiFetch('/api/handover/resume', { method: 'POST', body: JSON.stringify({ to }) });
          showToast('Bot aktif kembali untuk ' + to);
          await refreshAll();
        } catch (e) { showToast(e.message, true); }
      });
    }

    function autoResizeComposer(el) {
      el.style.height = '42px';
      el.style.height = Math.min(el.scrollHeight, 120) + 'px';
    }

    function handleComposerKeydown(ev) {
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        sendTestMessage(document.getElementById('btnSendMsg'));
      }
    }

    async function sendTestMessage(btn) {
      const to = document.getElementById('testSendTo').value.trim();
      const textEl = document.getElementById('testSendText');
      const text = textEl.value.trim();
      const bypassHandoverCheck = document.getElementById('testBypassHandover').checked;
      if (!to || !text) return showToast('Isi nomor tujuan dan pesan', true);
      return withBtnLoading(btn || document.getElementById('btnSendMsg'), async () => {
        try {
          await apiFetch('/api/send', { method: 'POST', body: JSON.stringify({ to, text, bypassHandoverCheck }) });
          textEl.value = '';
          textEl.style.height = '42px';
          showToast('Pesan terkirim');
          if (activeChatJid) await openChat(activeChatJid);
          await loadChatList();
        } catch (e) { showToast('Gagal kirim: ' + e.message, true); }
      });
    }

    async function loadChatList(silent = false) {
      try {
        const res = await apiFetch('/api/db/chats?limit=150');
        cachedChats = res.chats || [];
        renderChatList();
        if (!activeChatJid && cachedChats.length > 0) {
          openChat(cachedChats[0].chatJid);
        }
      } catch (e) {
        if (!silent && e.message !== 'Unauthorized') console.error(e);
      }
    }

    function applyLeftRailState(hidden) {
      const shell = document.getElementById('appShell');
      if (!shell) return;
      shell.classList.toggle('rail-hidden', hidden);
    }

    function toggleLeftRail() {
      const shell = document.getElementById('appShell');
      if (!shell) return;
      const nextHidden = !shell.classList.contains('rail-hidden');
      localStorage.setItem('wa_guard_rail_hidden', nextHidden ? '1' : '0');
      applyLeftRailState(nextHidden);
    }

    function applyOpsSideState(hidden) {
      const split = document.getElementById('opsSplit');
      const label = document.getElementById('toggleSideLabel');
      if (!split || !label) return;
      split.classList.toggle('side-hidden', hidden);
      label.textContent = hidden ? 'Tampilkan Panel' : 'Sembunyikan Panel';
    }

    function toggleOpsSide() {
      const split = document.getElementById('opsSplit');
      if (!split) return;
      const nextHidden = !split.classList.contains('side-hidden');
      localStorage.setItem('wa_guard_side_hidden', nextHidden ? '1' : '0');
      applyOpsSideState(nextHidden);
    }

    function renderChatList() {
      const q = (document.getElementById('chatSearchInput').value || '').toLowerCase();
      const filtered = cachedChats.filter(c =>
        c.chatJid.toLowerCase().includes(q) ||
        (c.contactName || '').toLowerCase().includes(q) ||
        (c.contactPhone || '').toLowerCase().includes(q) ||
        (c.lastMessageText || '').toLowerCase().includes(q)
      );
      const wrap = document.getElementById('chatListItems');
      if (!filtered.length) {
        wrap.innerHTML = '<div style="padding:14px" class="muted">Belum ada percakapan di SQLite.</div>';
        return;
      }
      wrap.innerHTML = filtered.map(c => {
        const phone = c.contactPhone || c.chatJid.split('@')[0];
        const title = c.contactName || fmtPhone(phone) || phone;
        const prefix = c.lastDirection === 'outbound_bot' ? 'Bot: ' : c.lastDirection === 'outbound_staff' ? 'Petugas: ' : '';
        const tokPart = c.totalTokens > 0 ? (' · ' + fmtNum(c.totalTokens) + ' tok') : '';
        return '<div class="thread-row ' + (c.chatJid === activeChatJid ? 'active' : '') + '" onclick="openChat(\\'' + escHtml(c.chatJid) + '\\')">' +
          '<div class="thread-top">' +
            '<span class="thread-name">' + escHtml(title) + '</span>' +
            '<span class="thread-time">' + escHtml(fmtTime(c.lastMessageAt)) + '</span>' +
          '</div>' +
          '<div class="thread-phone">' + escHtml(fmtPhone(phone)) + (c.chatType === 'group' ? ' · Grup' : '') + ' · ' + c.messageCount + ' pesan' + tokPart + '</div>' +
          '<div class="thread-preview">' + escHtml(prefix + c.lastMessageText) + '</div>' +
        '</div>';
      }).join('');
    }

    async function openChat(jid, silent = false) {
      const switched = activeChatJid !== jid;
      activeChatJid = jid;
      if (switched) activeChatLastMsgKey = '';
      renderChatList();
      const chatInfo = cachedChats.find(c => c.chatJid === jid);
      const phone = chatInfo?.contactPhone || jid.split('@')[0];
      const title = chatInfo?.contactName ? (chatInfo.contactName + ' · ' + fmtPhone(phone)) : fmtPhone(phone);
      document.getElementById('activeChatTitle').textContent = title;
      document.getElementById('activeChatActions').style.display = 'flex';
      if (switched || !silent) {
        document.getElementById('testSendTo').value = jid;
        document.getElementById('pauseTarget').value = jid;
      }
      const pane = document.getElementById('chatMessagesPane');
      const wasNearBottom = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 60;
      try {
        const res = await apiFetch('/api/db/messages?chatJid=' + encodeURIComponent(jid) + '&limit=200');
        const msgs = (res.messages || []).slice().reverse();
        const chatTokSum = chatInfo?.totalTokens || msgs.reduce((acc, m) => acc + (m.totalTokens || 0), 0);
        document.getElementById('activeChatSub').textContent =
          jid + ' · ' + res.total + ' pesan' + (chatTokSum > 0 ? ' · ' + fmtNum(chatTokSum) + ' token' : '');
        const msgKey = jid + ':' + res.total + ':' + (msgs.length ? msgs[msgs.length - 1].id : 0);
        if (silent && msgKey === activeChatLastMsgKey) return;
        activeChatLastMsgKey = msgKey;
        if (!msgs.length) {
          pane.innerHTML = '<div class="muted" style="margin:auto">Tidak ada pesan.</div>';
          return;
        }
        pane.innerHTML = msgs.map(m => {
          const tokBadge = m.totalTokens > 0
            ? '<span class="msg-tok" title="Prompt: ' + fmtNum(m.promptTokens) + ' | Completion: ' + fmtNum(m.completionTokens) + '">' + fmtNum(m.totalTokens) + ' tok (' + fmtNum(m.promptTokens) + '↑ ' + fmtNum(m.completionTokens) + '↓)</span>'
            : '';
          return '<div class="msg ' + escHtml(m.direction) + '">' +
            '<div class="msg-meta"><span>' + escHtml(m.senderName || m.senderPhone || 'Pasien') + '</span><span>&middot;</span><span>' + escHtml(fmtTime(m.createdAt)) + '</span>' + tokBadge + '</div>' +
            '<div>' + escHtml(m.text) + '</div>' +
          '</div>';
        }).join('');
        if (switched || wasNearBottom) {
          pane.scrollTop = pane.scrollHeight;
        }
      } catch (e) {
        if (!silent) pane.innerHTML = '<div class="muted">Error: ' + escHtml(e.message) + '</div>';
      }
    }

    async function pauseActiveChat(permanent, btn) {
      if (!activeChatJid) return;
      return withBtnLoading(btn, async () => {
        await apiFetch('/api/handover/pause', { method: 'POST', body: JSON.stringify({ to: activeChatJid, permanent }) });
        showToast('Bot di-pause');
        await refreshAll();
      });
    }

    async function resumeActiveChat(btn) {
      if (!activeChatJid) return;
      return withBtnLoading(btn, async () => {
        await apiFetch('/api/handover/resume', { method: 'POST', body: JSON.stringify({ to: activeChatJid }) });
        showToast('Bot diaktifkan lagi');
        await refreshAll();
      });
    }

    /* SQLite Studio */
    async function loadDbStats() {
      try {
        const res = await apiFetch('/api/db/stats');
        const s = res.stats;
        document.getElementById('dbPath').textContent = s.sqlitePath + ' (' + fmtBytes(s.fileSizeBytes) + ')';
        document.getElementById('dbSummary').textContent =
          s.totalMessages + ' rows | inbound ' + s.byDirection.inbound +
          ' · bot ' + s.byDirection.outbound_bot + ' · staff ' + s.byDirection.outbound_staff +
          (s.totalTokens > 0 ? ' | ' + fmtNum(s.totalTokens) + ' tokens' : '');
      } catch (e) { console.error(e); }
    }

    function switchDbTable(tableName) {
      dbActiveTable = tableName;
      dbCursorStack = [];
      closeRowInspector();
      const isLogs = tableName === 'activity_logs';
      document.getElementById('tabTableMessages').classList.toggle('active', !isLogs);
      document.getElementById('tabTableLogs').classList.toggle('active', isLogs);
      document.getElementById('dbFilterPhone').style.display = isLogs ? 'none' : '';
      document.getElementById('dbFilterDir').style.display = isLogs ? 'none' : '';
      document.getElementById('dbFilterLevel').style.display = isLogs ? '' : 'none';
      document.getElementById('btnExportCsv').style.display = isLogs ? 'none' : '';
      document.getElementById('btnExportJson').style.display = isLogs ? 'none' : '';
      document.getElementById('dbFilterSearch').placeholder = isLogs ? 'Cari log aktivitas...' : 'Cari isi pesan...';

      document.getElementById('dbTableHead').innerHTML = isLogs
        ? '<tr><th class="num" style="width:68px">id</th><th style="width:142px">created_at</th><th style="width:96px">level</th><th>message (klik baris untuk detail)</th><th style="width:260px">meta</th></tr>'
        : '<tr><th class="num" style="width:68px">id</th><th style="width:142px">created_at</th><th style="width:195px">chat_jid</th><th style="width:136px">direction</th><th style="width:130px">sender</th><th class="num" style="width:86px">tokens</th><th>text (klik baris untuk detail)</th></tr>';

      loadDbPage('reset');
    }

    function scheduleDbFilter() {
      clearTimeout(dbFilterTimer);
      dbFilterTimer = setTimeout(() => loadDbPage('reset'), 260);
    }

    function changeDbLimit() {
      dbLimit = Number(document.getElementById('dbPageSize').value) || 50;
      loadDbPage('reset');
    }

    function resetDbFilters() {
      document.getElementById('dbFilterSearch').value = '';
      document.getElementById('dbFilterPhone').value = '';
      document.getElementById('dbFilterDir').value = '';
      document.getElementById('dbFilterLevel').value = '';
      loadDbPage('reset');
    }

    async function loadDbPage(mode = 'reset') {
      if (dbAbortCtrl) dbAbortCtrl.abort();
      dbAbortCtrl = new AbortController();

      const search = document.getElementById('dbFilterSearch').value.trim();

      if (dbActiveTable === 'activity_logs') {
        const params = new URLSearchParams({ limit: String(dbLimit) });
        const level = document.getElementById('dbFilterLevel').value;
        if (search) params.set('search', search);
        if (level) params.set('level', level);

        if (mode === 'reset') {
          dbCursorStack = [];
          dbPageNum = 1;
        } else if (mode === 'next' && dbNextCursor != null) {
          dbCursorStack.push(dbNextCursor);
          dbPageNum += 1;
        } else if (mode === 'prev' && dbCursorStack.length > 0) {
          dbCursorStack.pop();
          dbPageNum = Math.max(1, dbPageNum - 1);
        }
        const currentBeforeId = dbCursorStack.length > 0 ? dbCursorStack[dbCursorStack.length - 1] : null;
        if (currentBeforeId != null) params.set('beforeId', String(currentBeforeId));

        try {
          const res = await apiFetch('/api/logs?' + params.toString(), { signal: dbAbortCtrl.signal });
          dbRowsCache = res.logs || [];
          dbNextCursor = res.nextCursor ?? null;
          const tbody = document.getElementById('dbTableBody');
          if (!dbRowsCache.length) {
            tbody.innerHTML = '<tr><td colspan="5" class="muted">Belum ada log aktivitas yang cocok.</td></tr>';
          } else {
            tbody.innerHTML = dbRowsCache.map((l, idx) => {
              const metaStr = l.meta ? JSON.stringify(l.meta) : '';
              const isSel = selectedRow && selectedRow.id === l.id;
              const pillCls = l.level === 'error' ? 'dir-outbound_staff' : l.level === 'warn' ? 'dir-outbound_bot' : 'dir-inbound';
              return '<tr data-idx="' + idx + '"' + (isSel ? ' class="selected"' : '') + '>' +
                '<td class="mono num">' + l.id + '</td>' +
                '<td class="mono">' + escHtml(fmtTime(l.timestamp)) + '</td>' +
                '<td><span class="dir-pill ' + pillCls + '" style="' + (l.level === 'error' ? 'background:var(--danger-tint);color:var(--danger)' : l.level === 'warn' ? 'background:var(--warn-tint);color:var(--warn-ink)' : '') + '">' + escHtml(l.level) + '</span></td>' +
                '<td title="' + escHtml(l.message) + '">' + escHtml(l.message) + '</td>' +
                '<td class="mono" title="' + escHtml(metaStr) + '">' + (metaStr ? escHtml(metaStr) : '<span class="cell-empty">&mdash;</span>') + '</td>' +
                '</tr>';
            }).join('');
          }
          const wrap = document.getElementById('dbGridWrap');
          if (wrap) wrap.scrollTop = 0;
          const qms = typeof res.queryMs === 'number' ? res.queryMs.toFixed(2) + ' ms' : '';
          document.getElementById('dbPageInfo').textContent =
            'activity_logs · Hal ' + dbPageNum + ' · ' + dbRowsCache.length + ' baris' + (qms ? ' · ' + qms : '');
          document.getElementById('dbFirstBtn').disabled = dbPageNum <= 1;
          document.getElementById('dbPrevBtn').disabled = dbPageNum <= 1;
          document.getElementById('dbNextBtn').disabled = !res.hasNext;
        } catch (e) {
          if (e.name === 'AbortError') return;
          showToast('Gagal memuat activity_logs: ' + e.message, true);
        }
        return;
      }

      const params = new URLSearchParams({ limit: String(dbLimit), skipCount: '1' });
      const phone = document.getElementById('dbFilterPhone').value.trim();
      const dir = document.getElementById('dbFilterDir').value;
      if (search) params.set('search', search);
      if (phone) params.set('senderPhone', phone);
      if (dir) params.set('direction', dir);

      if (mode === 'next' && dbNextCursor != null) {
        params.set('beforeId', String(dbNextCursor));
      } else if (mode === 'prev' && dbPrevCursor != null) {
        params.set('afterId', String(dbPrevCursor));
      }

      try {
        const res = await apiFetch('/api/db/messages?' + params.toString(), { signal: dbAbortCtrl.signal });
        if (mode === 'reset') dbPageNum = 1;
        else if (mode === 'next') dbPageNum += 1;
        else if (mode === 'prev') dbPageNum = Math.max(1, dbPageNum - 1);

        dbRowsCache = res.messages || [];
        dbNextCursor = res.nextCursor ?? null;
        dbPrevCursor = res.prevCursor ?? null;

        const tbody = document.getElementById('dbTableBody');
        if (!dbRowsCache.length) {
          tbody.innerHTML = '<tr><td colspan="7" class="muted">Tidak ada baris yang cocok.</td></tr>';
        } else {
          tbody.innerHTML = dbRowsCache.map((m, idx) => {
            const sender = (m.senderName || m.senderPhone || '').trim();
            const isSel = selectedRow && selectedRow.id === m.id;
            const tokCell = m.totalTokens > 0 ? escHtml(fmtNum(m.totalTokens)) : '<span class="cell-empty">&mdash;</span>';
            const tokTitle = m.totalTokens > 0 ? ('Prompt: ' + fmtNum(m.promptTokens) + ' | Completion: ' + fmtNum(m.completionTokens)) : '';
            return '<tr data-idx="' + idx + '"' + (isSel ? ' class="selected"' : '') + '>' +
              '<td class="mono num">' + m.id + '</td>' +
              '<td class="mono">' + escHtml(fmtTime(m.createdAt)) + '</td>' +
              '<td class="mono" title="' + escHtml(m.chatJid) + '">' + escHtml(m.chatJid) + '</td>' +
              '<td><span class="dir-pill dir-' + escHtml(m.direction) + '">' + escHtml(m.direction) + '</span></td>' +
              '<td title="' + escHtml(sender) + '">' + (sender ? escHtml(sender) : '<span class="cell-empty">&mdash;</span>') + '</td>' +
              '<td class="mono num" title="' + escHtml(tokTitle) + '">' + tokCell + '</td>' +
              '<td title="' + escHtml(m.text) + '">' + escHtml(m.text) + '</td>' +
              '</tr>';
          }).join('');
        }

        const wrap = document.getElementById('dbGridWrap');
        if (wrap) wrap.scrollTop = 0;

        const qms = typeof res.queryMs === 'number' ? res.queryMs.toFixed(2) + ' ms' : '';
        document.getElementById('dbPageInfo').textContent =
          'chat_messages · Hal ' + dbPageNum + ' · ' + dbRowsCache.length + ' baris' + (qms ? ' · ' + qms : '');
        document.getElementById('dbFirstBtn').disabled = dbPageNum <= 1;
        document.getElementById('dbPrevBtn').disabled = !res.hasPrev || dbPageNum <= 1;
        document.getElementById('dbNextBtn').disabled = !res.hasNext;
      } catch (e) {
        if (e.name === 'AbortError') return;
        showToast('Gagal memuat SQLite: ' + e.message, true);
      }
    }

    function handleDbRowClick(ev) {
      const tr = ev.target.closest('tr[data-idx]');
      if (!tr) return;
      const idx = Number(tr.getAttribute('data-idx'));
      const row = dbRowsCache[idx];
      if (!row) return;
      selectedRow = row;
      document.querySelectorAll('#dbTableBody tr.selected').forEach(el => el.classList.remove('selected'));
      tr.classList.add('selected');

      if (dbActiveTable === 'activity_logs') {
        document.getElementById('rowInspectorTitle').textContent = 'Log #' + row.id + ' · ' + row.level;
        document.getElementById('rowInspectorMeta').innerHTML =
          '<span class="k">Waktu</span><span class="mono">' + escHtml(new Date(row.timestamp).toLocaleString('id-ID')) + '</span>' +
          '<span class="k">Level</span><span class="mono">' + escHtml(row.level) + '</span>';
        document.getElementById('rowInspectorText').textContent =
          (row.message || '') + (row.meta ? '\\n\\n' + JSON.stringify(row.meta, null, 2) : '');
        document.getElementById('rowInspector').classList.add('open');
        return;
      }

      const tokLine = row.totalTokens > 0
        ? '<span class="k">Tokens</span><span class="mono">' + escHtml(fmtNum(row.totalTokens)) + ' (' + escHtml(fmtNum(row.promptTokens)) + ' in / ' + escHtml(fmtNum(row.completionTokens)) + ' out)</span>'
        : '';
      document.getElementById('rowInspectorTitle').textContent = 'Row #' + row.id + ' · ' + row.direction;
      document.getElementById('rowInspectorMeta').innerHTML =
        '<span class="k">Waktu</span><span class="mono">' + escHtml(new Date(row.createdAt).toLocaleString('id-ID')) + '</span>' +
        '<span class="k">Chat JID</span><span class="mono" style="word-break:break-all">' + escHtml(row.chatJid) + '</span>' +
        '<span class="k">Tipe</span><span>' + escHtml(row.chatType) + '</span>' +
        '<span class="k">Pengirim</span><span>' + escHtml(row.senderName || '—') + ' <span class="mono muted">(' + escHtml(row.senderPhone || '-') + ')</span></span>' +
        tokLine +
        '<span class="k">Msg ID</span><span class="mono" style="word-break:break-all">' + escHtml(row.messageId || '—') + '</span>';
      document.getElementById('rowInspectorText').textContent = row.text || '';
      document.getElementById('rowInspector').classList.add('open');
    }

    function closeRowInspector() {
      selectedRow = null;
      document.querySelectorAll('#dbTableBody tr.selected').forEach(el => el.classList.remove('selected'));
      document.getElementById('rowInspector').classList.remove('open');
    }

    async function copySelectedRowText() {
      if (!selectedRow) return;
      try {
        await navigator.clipboard.writeText(selectedRow.text || '');
        showToast('Teks disalin');
      } catch { showToast('Gagal menyalin', true); }
    }

    function openSelectedRowInInbox() {
      if (!selectedRow) return;
      const jid = selectedRow.chatJid;
      switchView('ops');
      openChat(jid);
    }

    function toggleSqlDrawer() {
      document.getElementById('sqlDrawer').classList.toggle('open');
    }

    async function runSqlQuery(btn) {
      return withBtnLoading(btn, async () => {
        const preset = document.getElementById('sqlPresetSelect').value;
        const errEl = document.getElementById('sqlQueryError');
        const wrap = document.getElementById('sqlQueryResultWrap');
        errEl.textContent = '';
        try {
          const res = await apiFetch('/api/db/query', { method: 'POST', body: JSON.stringify({ preset, limit: 25 }) });
          wrap.style.display = 'block';
          document.getElementById('sqlResultHead').innerHTML = '<tr>' + res.columns.map(c => '<th>' + escHtml(c) + '</th>').join('') + '</tr>';
          document.getElementById('sqlResultBody').innerHTML = res.rows.length
            ? res.rows.map(r => '<tr>' + res.columns.map(c => '<td class="mono">' + escHtml(r[c]) + '</td>').join('') + '</tr>').join('')
            : '<tr><td class="muted">0 baris</td></tr>';
        } catch (e) {
          wrap.style.display = 'none';
          errEl.textContent = e.message;
        }
      });
    }

    function downloadExport(format, chatJid = '') {
      const params = new URLSearchParams({ format });
      if (chatJid) params.set('chatJid', chatJid);
      window.open('/api/db/export?' + params.toString(), '_blank');
    }

    /* Settings */
    function splitCsv(v) {
      return v.split(',').map(s => s.trim()).filter(Boolean);
    }

    async function loadConfig(btn) {
      return withBtnLoading(btn, async () => {
        try {
          const res = await apiFetch('/api/config');
          currentConfig = res.config;
          document.getElementById('configPathInfo').textContent = res.configFilePath || 'Runtime OpenClaw';
          populateConfigForm(currentConfig);
          document.getElementById('rawConfigTextarea').value = JSON.stringify(currentConfig, null, 2);
          syncSettingsToc();
        } catch (e) { showToast('Gagal memuat config: ' + e.message, true); }
      });
    }

    function populateConfigForm(c) {
      document.getElementById('cfg_enabled').checked = !!c.enabled;
      document.getElementById('cfg_ignoreStatus').checked = !!c.ignoreStatus;
      document.getElementById('cfg_allowSelfChat').checked = !!c.allowSelfChat;
      document.getElementById('cfg_authDir').value = c.authDir || '';
      document.getElementById('cfg_stateFile').value = c.stateFile || '';
      document.getElementById('cfg_allowFrom').value = (c.allowFrom || []).join(', ');
      document.getElementById('cfg_blockFrom').value = (c.blockFrom || []).join(', ');

      document.getElementById('cfg_group_enabled').checked = !!c.group.enabled;
      document.getElementById('cfg_group_requireMention').checked = !!c.group.requireMention;
      document.getElementById('cfg_group_replyOnQuoteBot').checked = !!c.group.replyOnQuoteBot;
      document.getElementById('cfg_group_quoteReply').checked = !!c.group.quoteReply;
      document.getElementById('cfg_group_triggerPhones').value = (c.group.triggerOnMentionPhones || []).join(', ');
      document.getElementById('cfg_group_allowed').value = (c.group.allowedGroups || []).join(', ');
      document.getElementById('cfg_group_blocked').value = (c.group.blockedGroups || []).join(', ');

      document.getElementById('cfg_ho_enabled').checked = !!c.handover.enabled;
      document.getElementById('cfg_ho_resumeOnCustomer').checked = !!c.handover.resumeOnCustomerMessage;
      document.getElementById('cfg_ho_pauseMin').value = c.handover.pauseDurationMinutes;
      document.getElementById('cfg_ho_silenceMin').value = c.handover.minStaffSilenceMinutes;
      document.getElementById('cfg_ho_prefix').value = c.handover.commandPrefix || '/bot';
      document.getElementById('cfg_ho_staffPhones').value = (c.handover.staffPhones || []).join(', ');
      document.getElementById('cfg_ho_notifyPhones').value = (c.handover.notifyPhones || []).join(', ');
      document.getElementById('cfg_ho_markUnread').checked = c.handover.markUnreadOnEscalate !== false;

      document.getElementById('cfg_as_typing').checked = !!c.antiSpam.simulateTyping;
      document.getElementById('cfg_as_read').checked = !!c.antiSpam.markAsRead;
      document.getElementById('cfg_as_debounce').value = c.antiSpam.debounceMs;
      document.getElementById('cfg_as_minDelay').value = c.antiSpam.minReplyDelayMs;
      document.getElementById('cfg_as_maxDelay').value = c.antiSpam.maxReplyDelayMs;
      document.getElementById('cfg_as_maxIn').value = c.antiSpam.maxInboundPerMinute;
      document.getElementById('cfg_as_floodMute').value = c.antiSpam.floodMuteMinutes;
      document.getElementById('cfg_as_maxGlobalMin').value = c.antiSpam.maxGlobalMessagesPerMinute;

      document.getElementById('cfg_oc_enabled').checked = !!c.openclawGateway.enabled;
      document.getElementById('cfg_oc_url').value = c.openclawGateway.url || '';
      document.getElementById('cfg_oc_token').value = c.openclawGateway.token || '';
      document.getElementById('cfg_oc_agentId').value = c.openclawGateway.agentId || 'main';
      document.getElementById('cfg_oc_adminAgentId').value = c.openclawGateway.adminAgentId || 'main';
      document.getElementById('cfg_oc_adminPhones').value = (c.openclawGateway.adminPhones || []).join(', ');
      document.getElementById('cfg_oc_model').value = c.openclawGateway.model || 'openclaw';
      document.getElementById('cfg_oc_prompt').value = c.openclawGateway.systemPrompt || '';

      document.getElementById('cfg_cs_enabled').checked = !!c.chatStore.enabled;
      document.getElementById('cfg_cs_path').value = c.chatStore.sqlitePath || '';
      document.getElementById('cfg_cs_jsonl').checked = !!c.chatStore.enableJsonlMirror;
      document.getElementById('cfg_web_workspaceDir').value = (c.webUi && c.webUi.workspaceDir) || '';
      document.getElementById('cfg_web_adminWorkspaceDir').value = (c.webUi && c.webUi.adminWorkspaceDir) || '';

      document.getElementById('cfg_ar_enabled').checked = !!c.autoReply.enabled;
      document.getElementById('cfg_ar_useAgent').checked = !!c.autoReply.useOpenClawAgent;
      document.getElementById('cfg_ar_preferAgent').checked = !!c.autoReply.preferAgentOverRules;
      document.getElementById('cfg_ar_fallback').value = c.autoReply.fallbackMessage || '';
      renderRules(c.autoReply.rules || []);
    }

    function renderRules(rules) {
      const container = document.getElementById('rulesContainer');
      container.innerHTML = '';
      rules.forEach((r, idx) => {
        const div = document.createElement('div');
        div.className = 'rule-row';
        div.innerHTML =
          '<div class="rule-top">' +
            '<input class="rule-id mono" placeholder="id" value="' + escHtml(r.id || ('rule_' + (idx + 1))) + '" />' +
            '<select class="rule-type">' +
              '<option value="contains"' + (r.matchType === 'contains' ? ' selected' : '') + '>contains</option>' +
              '<option value="exact"' + (r.matchType === 'exact' ? ' selected' : '') + '>exact</option>' +
              '<option value="regex"' + (!r.matchType || r.matchType === 'regex' ? ' selected' : '') + '>regex</option>' +
            '</select>' +
            '<input class="rule-pattern mono" placeholder="pattern" value="' + escHtml(r.pattern || '') + '" />' +
            '<button class="danger" onclick="this.closest(\\'.rule-row\\').remove()">Hapus</button>' +
          '</div>' +
          '<textarea class="rule-reply" rows="2" style="width:100%" placeholder="Balasan...">' + escHtml(r.reply || '') + '</textarea>';
        container.appendChild(div);
      });
    }

    function addRuleRow() {
      const container = document.getElementById('rulesContainer');
      const div = document.createElement('div');
      div.className = 'rule-row';
      div.innerHTML =
        '<div class="rule-top">' +
          '<input class="rule-id mono" value="rule_' + (container.children.length + 1) + '" />' +
          '<select class="rule-type"><option value="contains">contains</option><option value="exact">exact</option><option value="regex" selected>regex</option></select>' +
          '<input class="rule-pattern mono" placeholder="kata kunci / regex" />' +
          '<button class="danger" onclick="this.closest(\\'.rule-row\\').remove()">Hapus</button>' +
        '</div>' +
        '<textarea class="rule-reply" rows="2" style="width:100%" placeholder="Teks balasan..."></textarea>';
      container.appendChild(div);
    }

    function collectConfigFromForm() {
      const base = JSON.parse(JSON.stringify(currentConfig || {}));
      const rules = Array.from(document.querySelectorAll('#rulesContainer .rule-row')).map(el => ({
        id: el.querySelector('.rule-id').value.trim() || undefined,
        matchType: el.querySelector('.rule-type').value,
        pattern: el.querySelector('.rule-pattern').value.trim(),
        reply: el.querySelector('.rule-reply').value,
      })).filter(r => r.pattern && r.reply);

      return Object.assign(base, {
        enabled: document.getElementById('cfg_enabled').checked,
        ignoreStatus: document.getElementById('cfg_ignoreStatus').checked,
        allowSelfChat: document.getElementById('cfg_allowSelfChat').checked,
        authDir: document.getElementById('cfg_authDir').value.trim(),
        stateFile: document.getElementById('cfg_stateFile').value.trim(),
        allowFrom: splitCsv(document.getElementById('cfg_allowFrom').value),
        blockFrom: splitCsv(document.getElementById('cfg_blockFrom').value),
        group: Object.assign(base.group || {}, {
          enabled: document.getElementById('cfg_group_enabled').checked,
          requireMention: document.getElementById('cfg_group_requireMention').checked,
          replyOnQuoteBot: document.getElementById('cfg_group_replyOnQuoteBot').checked,
          quoteReply: document.getElementById('cfg_group_quoteReply').checked,
          triggerOnMentionPhones: splitCsv(document.getElementById('cfg_group_triggerPhones').value),
          allowedGroups: splitCsv(document.getElementById('cfg_group_allowed').value),
          blockedGroups: splitCsv(document.getElementById('cfg_group_blocked').value),
        }),
        handover: Object.assign(base.handover || {}, {
          enabled: document.getElementById('cfg_ho_enabled').checked,
          resumeOnCustomerMessage: document.getElementById('cfg_ho_resumeOnCustomer').checked,
          pauseDurationMinutes: Number(document.getElementById('cfg_ho_pauseMin').value) || 60,
          minStaffSilenceMinutes: Number(document.getElementById('cfg_ho_silenceMin').value) || 0,
          commandPrefix: document.getElementById('cfg_ho_prefix').value.trim() || '/bot',
          staffPhones: splitCsv(document.getElementById('cfg_ho_staffPhones').value),
          notifyPhones: splitCsv(document.getElementById('cfg_ho_notifyPhones').value),
          markUnreadOnEscalate: document.getElementById('cfg_ho_markUnread').checked,
        }),
        antiSpam: Object.assign(base.antiSpam || {}, {
          simulateTyping: document.getElementById('cfg_as_typing').checked,
          markAsRead: document.getElementById('cfg_as_read').checked,
          debounceMs: Number(document.getElementById('cfg_as_debounce').value) || 0,
          minReplyDelayMs: Number(document.getElementById('cfg_as_minDelay').value) || 0,
          maxReplyDelayMs: Number(document.getElementById('cfg_as_maxDelay').value) || 0,
          maxInboundPerMinute: Number(document.getElementById('cfg_as_maxIn').value) || 10,
          floodMuteMinutes: Number(document.getElementById('cfg_as_floodMute').value) || 15,
          maxGlobalMessagesPerMinute: Number(document.getElementById('cfg_as_maxGlobalMin').value) || 18,
        }),
        openclawGateway: Object.assign(base.openclawGateway || {}, {
          enabled: document.getElementById('cfg_oc_enabled').checked,
          url: document.getElementById('cfg_oc_url').value.trim(),
          token: document.getElementById('cfg_oc_token').value,
          agentId: document.getElementById('cfg_oc_agentId').value.trim() || 'main',
          adminAgentId: document.getElementById('cfg_oc_adminAgentId').value.trim() || 'main',
          adminPhones: splitCsv(document.getElementById('cfg_oc_adminPhones').value),
          model: document.getElementById('cfg_oc_model').value.trim() || 'openclaw',
          systemPrompt: document.getElementById('cfg_oc_prompt').value,
        }),
        chatStore: Object.assign(base.chatStore || {}, {
          enabled: document.getElementById('cfg_cs_enabled').checked,
          sqlitePath: document.getElementById('cfg_cs_path').value.trim(),
          enableJsonlMirror: document.getElementById('cfg_cs_jsonl').checked,
        }),
        webUi: Object.assign(base.webUi || {}, {
          workspaceDir: document.getElementById('cfg_web_workspaceDir').value.trim(),
          adminWorkspaceDir: document.getElementById('cfg_web_adminWorkspaceDir').value.trim(),
        }),
        autoReply: Object.assign(base.autoReply || {}, {
          enabled: document.getElementById('cfg_ar_enabled').checked,
          useOpenClawAgent: document.getElementById('cfg_ar_useAgent').checked,
          preferAgentOverRules: document.getElementById('cfg_ar_preferAgent').checked,
          fallbackMessage: document.getElementById('cfg_ar_fallback').value,
          rules,
        }),
      });
    }

    function toggleRawJson() {
      rawJsonMode = !rawJsonMode;
      document.getElementById('configFormWrap').style.display = rawJsonMode ? 'none' : 'block';
      document.getElementById('configRawWrap').style.display = rawJsonMode ? 'flex' : 'none';
      document.getElementById('rawJsonBtn').textContent = rawJsonMode ? 'Mode Form' : 'Edit JSON';
      if (rawJsonMode) {
        document.getElementById('rawConfigTextarea').value = JSON.stringify(collectConfigFromForm(), null, 2);
      } else {
        try {
          const parsed = JSON.parse(document.getElementById('rawConfigTextarea').value);
          currentConfig = parsed;
          populateConfigForm(parsed);
          syncSettingsToc();
        } catch (e) { showToast('JSON tidak valid: ' + e.message, true); }
      }
    }

    async function saveConfig(btn) {
      return withBtnLoading(btn, async () => {
        try {
          const payload = rawJsonMode
            ? JSON.parse(document.getElementById('rawConfigTextarea').value)
            : collectConfigFromForm();
          const res = await apiFetch('/api/config', { method: 'PUT', body: JSON.stringify(payload) });
          currentConfig = res.config;
          populateConfigForm(currentConfig);
          document.getElementById('rawConfigTextarea').value = JSON.stringify(currentConfig, null, 2);
          showToast('Konfigurasi disimpan & diterapkan');
          await refreshAll();
        } catch (e) { showToast('Gagal menyimpan: ' + e.message, true); }
      });
    }

    /* Personality AI Editor */
    function switchPersonaScope(scope) {
      activePersonaScope = scope === 'admin' ? 'admin' : 'cs';
      document.getElementById('personaScopeCs').classList.toggle('active', activePersonaScope === 'cs');
      document.getElementById('personaScopeAdmin').classList.toggle('active', activePersonaScope === 'admin');
      loadPersonalityFiles();
    }

    let activeBlastJobId = null;

    async function loadBlastJobs(btn) {
      const run = async () => {
        try {
          const data = await apiFetch('/api/blast');
          const q = data.quota || {};
          document.getElementById('blastQuotaInfo').textContent =
            'Hari ini (' + (q.day || '-') + '): ' + (q.todaySent || 0) + ' / ' + (q.dailyLimit || 150) +
            ' terkirim · sisa ' + (q.remainingToday ?? 0) + ' · antrean ' + (q.queuedJobs || 0);

          const jobs = data.jobs || [];
          document.getElementById('blastJobCount').textContent = String(jobs.length);
          const listEl = document.getElementById('blastJobList');
          if (!jobs.length) {
            listEl.innerHTML = '<div class="muted" style="padding:18px;font-size:12px">Belum ada job notif kontrol. Kirim request POST /api/blast dari sistem Anda (klik Dokumentasi API untuk contoh Go, TS, Python, cURL).</div>';
            return;
          }

          listEl.innerHTML = jobs.map(j => {
            const active = j.id === activeBlastJobId ? ' active' : '';
            const badgeCls = j.status === 'completed' ? 'outbound_bot' : (j.status === 'running' || j.status === 'queued' ? 'outbound_staff' : 'inbound');
            const pct = j.total > 0 ? Math.round(((j.sent + j.failed + j.skipped) / j.total) * 100) : 100;
            return '<div class="thread-item' + active + '" onclick="openBlastJob(\\'' + escHtml(j.id) + '\\')">' +
              '<div class="t-row"><span class="t-name">' + escHtml(j.name) + '</span><span class="tag ' + badgeCls + '">' + escHtml(j.status) + '</span></div>' +
              '<div class="t-sub mono">' + escHtml(j.id) + ' · ' + escHtml(fmtTime(j.createdAt)) + '</div>' +
              '<div class="t-prev">' + j.sent + ' terkirim · ' + j.pending + ' antre · ' + j.skipped + ' skip · ' + j.failed + ' gagal (' + pct + '%)</div>' +
            '</div>';
          }).join('');

          if (!activeBlastJobId && jobs.length) {
            void openBlastJob(jobs[0].id);
          } else if (activeBlastJobId) {
            void openBlastJob(activeBlastJobId);
          }
        } catch (e) {
          showToast(e.message, true);
        }
      };
      return btn ? withBtnLoading(btn, run) : run();
    }

    async function openBlastJob(jobId) {
      activeBlastJobId = jobId;
      try {
        const data = await apiFetch('/api/blast/' + encodeURIComponent(jobId));
        const j = data.job;
        if (!j) return;
        document.getElementById('blastDetailTitle').textContent = j.name + ' (' + j.status + ')';
        const actEl = document.getElementById('blastDetailActions');
        if (j.status === 'queued' || j.status === 'running') {
          actEl.innerHTML = '<button class="danger" style="padding:3px 9px;font-size:11px" onclick="cancelBlastJob(\\'' + escHtml(j.id) + '\\', this)">Batalkan Job</button>';
        } else {
          actEl.innerHTML = '';
        }
        const rows = j.recipients || [];
        const tbody = document.getElementById('blastRecipientsBody');
        if (!rows.length) {
          tbody.innerHTML = '<tr><td colspan="5" class="muted" style="padding:18px">Tidak ada penerima.</td></tr>';
          return;
        }
        tbody.innerHTML = rows.map(r => {
          const cls = r.status === 'sent' ? 'outbound_bot' : (r.status === 'pending' ? 'outbound_staff' : 'inbound');
          return '<tr>' +
            '<td class="mono muted">' + (r.index + 1) + '</td>' +
            '<td class="mono">' + escHtml(r.to || r.jid) + '</td>' +
            '<td><span class="tag ' + cls + '">' + escHtml(r.status) + '</span></td>' +
            '<td style="max-width:360px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="' + escHtml(r.text) + '">' + escHtml(r.text) + '</td>' +
            '<td class="mono muted">' + escHtml(r.error || (r.processedAt ? fmtTime(r.processedAt) : '-')) + '</td>' +
          '</tr>';
        }).join('');
      } catch (e) {
        showToast(e.message, true);
      }
    }

    async function cancelBlastJob(jobId, btn) {
      return withBtnLoading(btn, async () => {
        try {
          await apiFetch('/api/blast/' + encodeURIComponent(jobId) + '/cancel', { method: 'POST' });
          showToast('Job blast dibatalkan');
          await loadBlastJobs();
        } catch (e) {
          showToast(e.message, true);
        }
      });
    }

    let activeApiDocsLang = 'go';
    let apiDocsTokenValue = '';
    let apiDocsTokenVisible = false;

    function getApiDocsSnippet(lang) {
      const base = window.location.origin || 'https://wa.domain-anda.com';
      const tok = (apiDocsTokenVisible && apiDocsTokenValue) ? apiDocsTokenValue : 'TOKEN_API_ANDA';
      if (lang === 'go') {
        return [
          'package main',
          '',
          'import (',
          '  "bytes"',
          '  "encoding/json"',
          '  "fmt"',
          '  "io"',
          '  "net/http"',
          '  "time"',
          ')',
          '',
          'type BlastRecipient struct {',
          '  To   string            \\x60json:"to"\\x60',
          '  Vars map[string]string \\x60json:"vars,omitempty"\\x60',
          '}',
          '',
          'type BlastRequest struct {',
          '  Name          string           \\x60json:"name"\\x60',
          '  Template      string           \\x60json:"template"\\x60',
          '  MinDelayMs    int              \\x60json:"minDelayMs"\\x60',
          '  MaxDelayMs    int              \\x60json:"maxDelayMs"\\x60',
          '  DedupeSameDay bool             \\x60json:"dedupeSameDay"\\x60',
          '  Recipients    []BlastRecipient \\x60json:"recipients"\\x60',
          '}',
          '',
          'func main() {',
          '  payload := BlastRequest{',
          '    Name:          "Notif Kontrol Besok",',
          '    Template:      "Halo {{nama}}, mengingatkan jadwal kontrol mata Anda besok {{tanggal}} di Klinik Mata dr. Haryo Bojonegoro ya.",',
          '    MinDelayMs:    15000,',
          '    MaxDelayMs:    35000,',
          '    DedupeSameDay: true,',
          '    Recipients: []BlastRecipient{',
          '      {To: "081234567890", Vars: map[string]string{"nama": "Pak Budi", "tanggal": "31 Des 2026"}},',
          '      {To: "085612345678", Vars: map[string]string{"nama": "Bu Siti", "tanggal": "31 Des 2026"}},',
          '    },',
          '  }',
          '  body, _ := json.Marshal(payload)',
          '  req, _ := http.NewRequest("POST", "' + base + '/api/blast", bytes.NewReader(body))',
          '  req.Header.Set("Authorization", "Bearer ' + tok + '")',
          '  req.Header.Set("Content-Type", "application/json")',
          '',
          '  client := &http.Client{Timeout: 15 * time.Second}',
          '  resp, err := client.Do(req)',
          '  if err != nil { panic(err) }',
          '  defer resp.Body.Close()',
          '  raw, _ := io.ReadAll(resp.Body)',
          '  fmt.Println(resp.StatusCode, string(raw))',
          '}',
        ].join('\\n');
      }
      if (lang === 'ts') {
        return [
          'const res = await fetch("' + base + '/api/blast", {',
          '  method: "POST",',
          '  headers: {',
          '    "Authorization": "Bearer ' + tok + '",',
          '    "Content-Type": "application/json",',
          '  },',
          '  body: JSON.stringify({',
          '    name: "Notif Kontrol Besok",',
          '    template: "Halo {{nama}}, mengingatkan jadwal kontrol mata Anda besok {{tanggal}} di Klinik Mata dr. Haryo Bojonegoro ya.",',
          '    minDelayMs: 15000,',
          '    maxDelayMs: 35000,',
          '    dedupeSameDay: true,',
          '    recipients: [',
          '      { to: "081234567890", vars: { nama: "Pak Budi", tanggal: "31 Des 2026" } },',
          '      { to: "085612345678", vars: { nama: "Bu Siti", tanggal: "31 Des 2026" } },',
          '    ],',
          '  }),',
          '});',
          '',
          'const data = await res.json();',
          'console.log(res.status, data); // 202 Accepted + job.id',
        ].join('\\n');
      }
      if (lang === 'py') {
        return [
          'import requests',
          '',
          'resp = requests.post(',
          '    "' + base + '/api/blast",',
          '    headers={"Authorization": "Bearer ' + tok + '"},',
          '    json={',
          '        "name": "Notif Kontrol Besok",',
          '        "template": "Halo {{nama}}, mengingatkan jadwal kontrol mata Anda besok {{tanggal}} di Klinik Mata dr. Haryo Bojonegoro ya.",',
          '        "minDelayMs": 15000,',
          '        "maxDelayMs": 35000,',
          '        "dedupeSameDay": True,',
          '        "recipients": [',
          '            {"to": "081234567890", "vars": {"nama": "Pak Budi", "tanggal": "31 Des 2026"}},',
          '            {"to": "085612345678", "vars": {"nama": "Bu Siti", "tanggal": "31 Des 2026"}},',
          '        ],',
          '    },',
          '    timeout=15,',
          ')',
          'print(resp.status_code, resp.json())',
        ].join('\\n');
      }
      return [
        'curl -X POST "' + base + '/api/blast" \\\\',
        '  -H "Authorization: Bearer ' + tok + '" \\\\',
        '  -H "Content-Type: application/json" \\\\',
        '  -d \\'{',
        '    "name": "Notif Kontrol Besok",',
        '    "template": "Halo {{nama}}, mengingatkan jadwal kontrol mata Anda besok {{tanggal}} di Klinik Mata dr. Haryo Bojonegoro ya.",',
        '    "minDelayMs": 15000,',
        '    "maxDelayMs": 35000,',
        '    "dedupeSameDay": true,',
        '    "recipients": [',
        '      { "to": "081234567890", "vars": { "nama": "Pak Budi", "tanggal": "31 Des 2026" } },',
        '      { "to": "085612345678", "vars": { "nama": "Bu Siti", "tanggal": "31 Des 2026" } }',
        '    ]',
        '  }\\'',
      ].join('\\n');
    }

    async function renderApiDocsPage() {
      const base = window.location.origin || 'https://wa.domain-anda.com';
      const el = document.getElementById('apiDocsBaseUrl');
      if (el) el.textContent = 'Base URL: ' + base;
      try {
        const res = await apiFetch('/api/config');
        loadedConfig = res.config || loadedConfig;
        apiDocsTokenValue = (loadedConfig && loadedConfig.webUi && loadedConfig.webUi.authToken) ? loadedConfig.webUi.authToken : '';
      } catch {
        // Keep cached token if fetch fails
      }
      const inp = document.getElementById('apiDocsTokenInput');
      if (inp) {
        inp.value = apiDocsTokenValue;
        inp.type = apiDocsTokenVisible ? 'text' : 'password';
      }
      const toggleBtn = document.getElementById('apiDocsToggleTokenBtn');
      if (toggleBtn) toggleBtn.textContent = apiDocsTokenVisible ? 'Sembunyikan' : 'Tampilkan';
      switchApiDocsLang(activeApiDocsLang);
    }

    function toggleApiDocsToken() {
      apiDocsTokenVisible = !apiDocsTokenVisible;
      const inp = document.getElementById('apiDocsTokenInput');
      if (inp) inp.type = apiDocsTokenVisible ? 'text' : 'password';
      const btn = document.getElementById('apiDocsToggleTokenBtn');
      if (btn) btn.textContent = apiDocsTokenVisible ? 'Sembunyikan' : 'Tampilkan';
      switchApiDocsLang(activeApiDocsLang);
    }

    function copyApiDocsToken() {
      if (!apiDocsTokenValue) {
        return showToast('Token belum diatur — klik Generate & Simpan Token dulu', true);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(apiDocsTokenValue).then(() => showToast('API Token disalin ke clipboard'));
      } else {
        const inp = document.getElementById('apiDocsTokenInput');
        if (inp) {
          const prev = inp.type;
          inp.type = 'text';
          inp.select();
          document.execCommand('copy');
          inp.type = prev;
          showToast('API Token disalin ke clipboard');
        }
      }
    }

    function generateRandomHexToken() {
      const bytes = new Uint8Array(24);
      window.crypto.getRandomValues(bytes);
      return 'wag_' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    }

    async function doGenerateAndSaveApiToken(btn) {
      return withBtnLoading(btn, async () => {
        try {
          const cfgRes = await apiFetch('/api/config');
          const cfg = JSON.parse(JSON.stringify(cfgRes.config || {}));
          const newToken = generateRandomHexToken();
          cfg.webUi = Object.assign(cfg.webUi || {}, { authToken: newToken });
          const saveRes = await apiFetch('/api/config', {
            method: 'PUT',
            body: JSON.stringify(cfg),
          });
          loadedConfig = saveRes.config || cfg;
          apiDocsTokenValue = newToken;
          apiDocsTokenVisible = true;
          const inp = document.getElementById('apiDocsTokenInput');
          if (inp) { inp.value = newToken; inp.type = 'text'; }
          const tBtn = document.getElementById('apiDocsToggleTokenBtn');
          if (tBtn) tBtn.textContent = 'Sembunyikan';
          switchApiDocsLang(activeApiDocsLang);
          showToast('API Token baru berhasil dibuat & disimpan');
        } catch (e) {
          showToast('Gagal menyimpan token: ' + e.message, true);
        }
      });
    }

    function promptGenerateApiToken(btn) {
      if (apiDocsTokenValue) {
        openConfirmModal({
          title: 'Ganti API Token?',
          body: 'Token lama akan langsung diganti dengan token baru. Sistem eksternal yang masih memakai token lama perlu diperbarui.',
          confirmText: 'Generate Token Baru',
          danger: true,
          onConfirm: () => doGenerateAndSaveApiToken(btn),
        });
      } else {
        void doGenerateAndSaveApiToken(btn);
      }
    }

    function switchApiDocsLang(lang) {
      activeApiDocsLang = lang;
      document.querySelectorAll('#apiDocsLangTabs button').forEach(b => {
        b.classList.toggle('solid', b.dataset.lang === lang);
      });
      document.getElementById('apiDocsCode').textContent = getApiDocsSnippet(lang);
    }

    function copyApiDocsCode() {
      const code = document.getElementById('apiDocsCode').textContent || '';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(() => showToast('Contoh kode ' + activeApiDocsLang.toUpperCase() + ' disalin'));
      } else {
        showToast('Salin manual dari kotak kode', true);
      }
    }

    async function loadPersonalityFiles() {
      try {
        const res = await apiFetch('/api/workspace/files?scope=' + encodeURIComponent(activePersonaScope));
        personaFilesCache = res.files || [];
        document.getElementById('personaWorkspaceDir').textContent = '[' + (res.agentId || activePersonaScope) + '] ' + res.workspaceDir;
        renderPersonalityList();
        await openPersonalityFile(activePersonaFile || 'SOUL.md');
      } catch (e) {
        showToast('Gagal memuat workspace: ' + e.message, true);
      }
    }

    function renderPersonalityList() {
      const wrap = document.getElementById('personaFileList');
      wrap.innerHTML = personaFilesCache.map(f =>
        '<button class="persona-item ' + (f.name === activePersonaFile ? 'active' : '') + '" onclick="openPersonalityFile(\\'' + escHtml(f.name) + '\\')">' +
          '<div class="persona-item-top">' +
            '<span class="persona-name">' + escHtml(f.name) + '</span>' +
            '<span class="persona-badge ' + (f.exists ? 'exists' : '') + '">' + (f.exists ? fmtBytes(f.sizeBytes) : 'baru') + '</span>' +
          '</div>' +
          '<div class="persona-desc">' + escHtml(f.description) + '</div>' +
        '</button>'
      ).join('');
    }

    async function openPersonalityFile(name, btn) {
      activePersonaFile = name;
      renderPersonalityList();
      return withBtnLoading(btn, async () => {
        try {
          const res = await apiFetch('/api/workspace/file?scope=' + encodeURIComponent(activePersonaScope) + '&name=' + encodeURIComponent(name));
          document.getElementById('personaActiveName').textContent = res.name + ' (' + activePersonaScope + ')';
          document.getElementById('personaActiveDesc').textContent = res.description || '';
          document.getElementById('personaMetaInfo').textContent = res.exists && res.updatedAt
            ? 'Diubah ' + fmtTime(res.updatedAt)
            : 'Belum ada (akan dibuat saat disimpan)';
          document.getElementById('personaEditor').value = res.content || '';
        } catch (e) {
          showToast('Gagal membuka file: ' + e.message, true);
        }
      });
    }

    async function savePersonalityFile(btn) {
      const content = document.getElementById('personaEditor').value;
      return withBtnLoading(btn, async () => {
        try {
          const res = await apiFetch('/api/workspace/file', {
            method: 'PUT',
            body: JSON.stringify({ scope: activePersonaScope, name: activePersonaFile, content }),
          });
          document.getElementById('personaMetaInfo').textContent = 'Tersimpan · ' + fmtTime(res.updatedAt);
          showToast(res.message || (activePersonaFile + ' tersimpan'));
          const filesRes = await apiFetch('/api/workspace/files?scope=' + encodeURIComponent(activePersonaScope));
          personaFilesCache = filesRes.files || [];
          renderPersonalityList();
        } catch (e) {
          showToast('Gagal menyimpan: ' + e.message, true);
        }
      });
    }

    async function initAll() {
      if (window.location.hash) {
        history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      applyLeftRailState(localStorage.getItem('wa_guard_rail_hidden') !== '0');
      applyOpsSideState(localStorage.getItem('wa_guard_side_hidden') === '1');
      await Promise.all([refreshAll(), loadChatList()]);
      if (!window.__pollTimer) {
        window.__pollTimer = setInterval(() => {
          refreshAll();
        }, 2500);
      }
    }

    (async () => {
      try {
        const st = await apiFetch('/api/auth/status');
        if (!st.authenticated) {
          showAuthScreen(Boolean(st.needsSetup));
          return;
        }
        currentUser = st.username;
        document.getElementById('railUser').textContent = currentUser || 'admin';
        document.getElementById('authOverlay').classList.remove('show');
        await initAll();
      } catch {
        showAuthScreen(false);
      }
    })();
  </script>
</body>
</html>`;
}
