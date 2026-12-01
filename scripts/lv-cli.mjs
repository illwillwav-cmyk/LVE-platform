#!/usr/bin/env node
/**
 * LVE CLI (Zero external dependencies, Node 20+)
 *
 * Authenticates via standard Supabase office login (respecting all RLS and Tech Wall policies).
 * Reads credentials from .env.cli (in repo root) or LV_* environment variables.
 *
 * Usage:
 *   npm run lv -- --help
 *   npm run lv -- estimates list [--status draft] [--json]
 *   npm run lv -- estimates get <E-1002 | uuid> [--json]
 *   npm run lv -- estimates import-json <spec.json>
 *   npm run lv -- customers list [--search "Shamrock"]
 *   npm run lv -- customers add --name "Customer Name" [--street "123 Main" --city "Chandler" --province "AZ"]
 *   npm run lv -- items list [--search "camera"]
 *   npm run lv -- labour-classes
 *   npm run lv -- jobs list
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvFile(path.join(ROOT, ".env.cli"));

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        flags[k] = true;
      } else {
        flags[k] = next;
        i++;
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function printHelp() {
  console.log(`
LVE CLI (Zero Dependencies)

Setup:
  1. cp .env.cli.example .env.cli
  2. Fill in LV_SUPABASE_URL, LV_SUPABASE_PUBLISHABLE_KEY, LV_EMAIL, LV_PASSWORD

Commands:
  estimates list [--status draft] [--json]
  estimates get <E-1002 | uuid> [--json]
  estimates import-json <path-to-spec.json> [--json]
  customers list [--search <text>] [--json]
  customers add --name "<Name>" [--street "<Addr>" --city "<City>" --province "AZ"]
  items list [--search <text>] [--json]
  labour-classes [--json]
  jobs list [--json]

Example import-json spec:
  {
    "customerName": "Faith Family Church - Chandler (ESC / Security 101)",
    "site": { "street1": "Hamilton St", "city": "Chandler", "province": "AZ" },
    "title": "Faith Family Church - Chandler (Labor Only)",
    "sections": [
      {
        "name": "Interior Cameras",
        "isAlternate": false,
        "lines": [
          { "description": "QND-C8013R Interior Dome (Customer Provided)", "qty": 26, "unitCost": 0, "hoursPerUnit": 1.0 }
        ]
      }
    ]
  }
`.trim());
}

class SupabaseRestClient {
  constructor(url, apiKey, accessToken) {
    this.url = url.replace(/\/$/, "");
    this.apiKey = apiKey;
    this.token = accessToken;
  }

  async req(method, endpoint, { body, prefer } = {}) {
    const headers = {
      apikey: this.apiKey,
      Authorization: `Bearer ${this.token}`,
      "Content-Type": "application/json",
    };
    if (prefer) headers.Prefer = prefer;
    const res = await fetch(`${this.url}${endpoint}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      const msg = data?.message || data?.error_description || data?.error || text || res.statusText;
      throw new Error(`HTTP ${res.status} (${method} ${endpoint}): ${msg}`);
    }
    return data;
  }

  get(table, qs = "") {
    return this.req("GET", `/rest/v1/${table}${qs ? "?" + qs : ""}`);
  }
  insert(table, payload, returnRep = true) {
    return this.req("POST", `/rest/v1/${table}`, {
      body: payload,
      prefer: returnRep ? "return=representation" : "return=minimal",
    });
  }
  del(table, qs) {
    return this.req("DELETE", `/rest/v1/${table}?${qs}`, { prefer: "return=minimal" });
  }
  rpc(fn, params) {
    return this.req("POST", `/rest/v1/rpc/${fn}`, { body: params });
  }
}

async function getClient() {
  const url = (process.env.LV_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.LV_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
  const email = process.env.LV_EMAIL || "";
  const password = process.env.LV_PASSWORD || "";

  const missing = [];
  if (!url) missing.push("LV_SUPABASE_URL");
  if (!key) missing.push("LV_SUPABASE_PUBLISHABLE_KEY");
  if (!email) missing.push("LV_EMAIL");
  if (!password) missing.push("LV_PASSWORD");
  if (missing.length) {
    console.error(`Missing required config in .env.cli or environment: ${missing.join(", ")}`);
    console.error(`Copy .env.cli.example to .env.cli and fill in your office credentials.`);
    process.exit(1);
  }

  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    console.error(`Supabase login failed: ${data.error_description || data.msg || res.statusText}`);
    process.exit(1);
  }
  return new SupabaseRestClient(url, key, data.access_token);
}

async function cmdEstimatesList(sb, flags) {
  const params = new URLSearchParams({
    select: "id,estimate_number,title,status,value_cents,created_at,customers(name)",
    is_template: "eq.false",
    order: "estimate_number.desc",
    limit: "50",
  });
  if (flags.status) params.set("status", `eq.${flags.status}`);
  const rows = await sb.get("estimates", params.toString());
  if (flags.json) return console.log(JSON.stringify(rows, null, 2));
  if (!rows.length) return console.log("No estimates found.");
  for (const r of rows) {
    const num = r.estimate_number ? `E-${r.estimate_number}` : "TEMPLATE";
    const cust = r.customers?.name || "(no customer)";
    const val = `$${(Number(r.value_cents || 0) / 100).toFixed(2)}`;
    console.log(`${num.padEnd(8)} | ${r.status.padEnd(8)} | ${val.padStart(11)} | ${cust} — ${r.title} (${r.id})`);
  }
}

async function cmdEstimatesGet(sb, idOrNum, flags) {
  if (!idOrNum) {
    console.error("Usage: lv estimates get <E-1002 | uuid>");
    process.exit(1);
  }
  const params = new URLSearchParams({ select: "*,customers(name),properties(street1,city,province)" });
  const m = /^E?-?(\d+)$/i.exec(idOrNum);
  if (m) params.set("estimate_number", `eq.${Number(m[1])}`);
  else params.set("id", `eq.${idOrNum}`);
  const rows = await sb.get("estimates", params.toString());
  if (!rows.length) {
    console.error(`Estimate not found: ${idOrNum}`);
    process.exit(1);
  }
  const est = rows[0];
  const sections = await sb.get(
    "estimate_sections",
    new URLSearchParams({ select: "*", version_id: `eq.${est.current_version_id}`, order: "sort_order.asc" }).toString()
  );
  const lines = await sb.get(
    "estimate_lines",
    new URLSearchParams({ select: "*", version_id: `eq.${est.current_version_id}`, order: "sort_order.asc" }).toString()
  );

  if (flags.json) return console.log(JSON.stringify({ estimate: est, sections, lines }, null, 2));
  console.log(`E-${est.estimate_number}: ${est.title} [${est.status}]`);
  console.log(`Customer: ${est.customers?.name || "—"} | Site: ${est.properties?.street1 || "—"}`);
  console.log(`ID: ${est.id}`);
  for (const s of sections) {
    const sLines = lines.filter((l) => l.section_id === s.id);
    const hrs = sLines.reduce((acc, l) => acc + Number(l.quantity) * Number(l.labour_hours_per_unit), 0);
    console.log(`\n  [${s.is_alternate ? "ALTERNATE" : "SECTION"}] ${s.name} (${sLines.length} lines, ${hrs.toFixed(2)} hrs)`);
    for (const l of sLines) {
      const cost = (Number(l.unit_cost_cents) / 100).toFixed(2);
      console.log(`    - ${l.quantity} ${l.unit} | $${cost} | ${l.labour_hours_per_unit} h/u | ${l.description}`);
    }
  }
}

async function cmdEstimatesImportJson(sb, filePath, flags) {
  if (!filePath || !fs.existsSync(filePath)) {
    console.error("Usage: lv estimates import-json <spec.json>");
    process.exit(1);
  }
  const spec = JSON.parse(fs.readFileSync(filePath, "utf8"));

  let customerId = spec.customerId || null;
  if (!customerId) {
    if (!spec.customerName) throw new Error("Spec JSON must include customerId or customerName.");
    const existing = await sb.get(
      "customers",
      new URLSearchParams({ select: "id,name", name: `ilike.${spec.customerName}`, limit: "1" }).toString()
    );
    if (existing.length) {
      customerId = existing[0].id;
    } else {
      const created = await sb.insert("customers", { name: spec.customerName, company_name: spec.customerName });
      customerId = created[0].id;
    }
  }

  let propertyId = spec.propertyId || null;
  if (!propertyId && spec.site?.street1) {
    const existingSite = await sb.get(
      "properties",
      new URLSearchParams({ select: "id", customer_id: `eq.${customerId}`, street1: `ilike.${spec.site.street1}`, limit: "1" }).toString()
    );
    if (existingSite.length) {
      propertyId = existingSite[0].id;
    } else {
      const createdSite = await sb.insert("properties", {
        customer_id: customerId,
        street1: spec.site.street1,
        city: spec.site.city || "",
        province: spec.site.province || "AZ",
        postal_code: spec.site.postalCode || "",
        country: spec.site.country || "US",
      });
      propertyId = createdSite[0].id;
    }
  }

  const estId = await sb.rpc("create_estimate", {
    p_title: spec.title || "Untitled Estimate",
    p_customer_id: customerId,
    p_property_id: propertyId,
  });

  const est = (await sb.get("estimates", new URLSearchParams({ select: "id,estimate_number,current_version_id", id: `eq.${estId}` }).toString()))[0];
  const ver = (await sb.get("estimate_versions", new URLSearchParams({ select: "id,default_labour_class_id", id: `eq.${est.current_version_id}` }).toString()))[0];

  if (Array.isArray(spec.sections) && spec.sections.length > 0) {
    await sb.del("estimate_sections", `version_id=eq.${ver.id}`);
  }

  let totalLines = 0;
  let totalHours = 0;
  for (let si = 0; si < (spec.sections || []).length; si++) {
    const s = spec.sections[si];
    const secRow = (await sb.insert("estimate_sections", {
      version_id: ver.id,
      name: s.name,
      sort_order: si + 1,
      is_alternate: Boolean(s.isAlternate),
    }))[0];

    const linesToInsert = (s.lines || []).map((l, li) => {
      const qty = Number(l.qty ?? 1);
      const hpu = Number(l.hoursPerUnit ?? 0);
      totalHours += qty * hpu;
      totalLines++;
      return {
        version_id: ver.id,
        section_id: secRow.id,
        sort_order: li + 1,
        description: l.description,
        unit: l.unit || "ea",
        measure: l.measure || "count",
        quantity: qty,
        unit_cost_cents: Math.round(Number(l.unitCost ?? 0) * 100),
        labour_hours_per_unit: hpu,
        labour_class_id: l.labourClassId || ver.default_labour_class_id,
      };
    });
    if (linesToInsert.length) {
      await sb.insert("estimate_lines", linesToInsert, false);
    }
  }

  const siteBase = (process.env.LV_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
  const result = {
    estimateId: est.id,
    estimateNumber: `E-${est.estimate_number}`,
    url: `${siteBase}/estimates/${est.id}`,
    sections: (spec.sections || []).length,
    lines: totalLines,
    totalHours: Number(totalHours.toFixed(2)),
  };
  if (flags.json) return console.log(JSON.stringify(result, null, 2));
  console.log(`Created Draft ${result.estimateNumber} (${result.sections} sections, ${result.lines} lines, ${result.totalHours} hrs)`);
  console.log(`Open: ${result.url}`);
}

async function cmdCustomersList(sb, flags) {
  const params = new URLSearchParams({ select: "id,name,email,phone", is_archived: "eq.false", order: "name.asc", limit: "100" });
  if (flags.search) params.set("name", `ilike.*${flags.search}*`);
  const rows = await sb.get("customers", params.toString());
  if (flags.json) return console.log(JSON.stringify(rows, null, 2));
  for (const r of rows) console.log(`${r.name} | ${r.email || "—"} | ${r.id}`);
}

async function cmdCustomersAdd(sb, flags) {
  if (!flags.name) {
    console.error('Usage: lv customers add --name "<Name>" [--street "<Addr>" --city "<City>" --province "AZ"]');
    process.exit(1);
  }
  const c = (await sb.insert("customers", { name: flags.name, company_name: flags.name }))[0];
  let p = null;
  if (flags.street) {
    p = (await sb.insert("properties", {
      customer_id: c.id,
      street1: flags.street,
      city: flags.city || "",
      province: flags.province || "AZ",
      country: "US",
    }))[0];
  }
  console.log(JSON.stringify({ customer: c, property: p }, null, 2));
}

async function cmdItemsList(sb, flags) {
  const params = new URLSearchParams({ select: "id,name,unit,unit_cost_cents,labour_hours_per_unit,device_type", is_active: "eq.true", order: "name.asc", limit: "100" });
  if (flags.search) params.set("name", `ilike.*${flags.search}*`);
  const rows = await sb.get("items", params.toString());
  if (flags.json) return console.log(JSON.stringify(rows, null, 2));
  for (const r of rows) {
    console.log(`${r.name} | ${r.unit} | $${(Number(r.unit_cost_cents) / 100).toFixed(2)} | ${r.labour_hours_per_unit} h | ${r.device_type || "—"}`);
  }
}

async function cmdLabourClasses(sb, flags) {
  const rows = await sb.get("labour_classes", new URLSearchParams({ select: "id,name,cost_rate_cents,is_active", order: "sort_order.asc" }).toString());
  if (flags.json) return console.log(JSON.stringify(rows, null, 2));
  for (const r of rows) {
    console.log(`${r.name} | $${(Number(r.cost_rate_cents) / 100).toFixed(2)}/hr | active=${r.is_active} | ${r.id}`);
  }
}

async function cmdJobsList(sb, flags) {
  const rows = await sb.get(
    "jobs",
    new URLSearchParams({ select: "id,job_number,phase_no,title,status,customers(name)", order: "job_number.desc", limit: "50" }).toString()
  );
  if (flags.json) return console.log(JSON.stringify(rows, null, 2));
  for (const r of rows) {
    const lbl = r.phase_no ? `J-${r.job_number}-${r.phase_no}` : `J-${r.job_number}`;
    console.log(`${lbl.padEnd(10)} | ${r.status.padEnd(10)} | ${r.customers?.name || "—"} — ${r.title} (${r.id})`);
  }
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || positional.length === 0) return printHelp();

  const [group, sub, arg1] = positional;
  const sb = await getClient();

  if (group === "estimates" && sub === "list") return cmdEstimatesList(sb, flags);
  if (group === "estimates" && sub === "get") return cmdEstimatesGet(sb, arg1, flags);
  if (group === "estimates" && sub === "import-json") return cmdEstimatesImportJson(sb, arg1, flags);
  if (group === "customers" && sub === "list") return cmdCustomersList(sb, flags);
  if (group === "customers" && sub === "add") return cmdCustomersAdd(sb, flags);
  if (group === "items" && sub === "list") return cmdItemsList(sb, flags);
  if (group === "labour-classes") return cmdLabourClasses(sb, flags);
  if (group === "jobs" && sub === "list") return cmdJobsList(sb, flags);

  console.error(`Unknown command: ${positional.join(" ")}`);
  printHelp();
  process.exit(1);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
