// Library page stylesheet — split out of library-gallery.ts.
//
// Same graphite palette as the editor chrome (src/styles/main.css): one neutral
// ramp, one blue accent, flat (no shadows). The variable NAMES stay the
// Library's own (--bg, --panel, --acc…) because the assets drawer bridges them
// onto the editor's tokens (library-assets.ts).
//
// Layout: a two-row sticky header — title, search and actions, then ONE
// toolbar (type tabs on the left; folder, collection, sort and view on the
// right) — over a dense card grid. Cards carry name and meta only; collection,
// rename, move and delete live behind the card's ⋯ menu.

export const LIBRARY_STYLE = `:root{--bg:#0e0e10;--fg:#ececef;--panel:#18181b;--panel2:#1f1f23;--panel3:#28282d;--bd:#2a2a2f;--bd2:#3a3a41;--mut:#9a9aa3;--mut2:#5d5d66;--acc:#3d8bfd;--acc2:#2563eb;--danger:#e5484d}
:root[data-theme=light]{--bg:#f4f4f5;--fg:#18181b;--panel:#fff;--panel2:#f6f6f7;--panel3:#ececee;--bd:#e4e4e7;--bd2:#d1d1d6;--mut:#6b6b74;--mut2:#a1a1aa;--acc:#2563eb;--acc2:#1d4ed8}
*{box-sizing:border-box}
body{margin:0;font:13px/1.45 Inter,system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--fg)}
button,select,input{font:inherit;color:inherit}
header{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--bd)}
.top{display:flex;align-items:center;gap:14px;padding:12px 24px}
.ttl{display:flex;align-items:baseline;gap:10px;min-width:0}
h1{margin:0;font-size:16px;font-weight:600;letter-spacing:-.01em}
.stat{color:var(--mut);font-size:12px;white-space:nowrap}
.live-dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--mut2);margin-left:6px;vertical-align:middle;transition:background .3s}
.live-dot.on{background:#22c55e}
.search{flex:1;max-width:460px;margin-left:auto;position:relative}
.search svg{position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--mut2);pointer-events:none}
#q{width:100%;height:32px;padding:0 12px 0 32px;border-radius:7px;border:1px solid var(--bd);background:var(--panel);font-size:13px;outline:none}
#q:focus{border-color:var(--acc)}
.acts{display:flex;gap:6px;flex:none}
.btn{height:32px;display:inline-flex;align-items:center;gap:6px;padding:0 12px;border-radius:7px;border:1px solid var(--bd);background:var(--panel);font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap}
.btn:hover{border-color:var(--bd2);background:var(--panel2)}
.btn.icon{width:32px;padding:0;justify-content:center}
.btn[hidden]{display:none}
.bar2{display:flex;align-items:center;gap:12px;padding:0 24px 10px}
.types{display:flex;gap:2px;padding:2px;border-radius:8px;background:var(--panel2);border:1px solid var(--bd);overflow-x:auto;scrollbar-width:none;min-width:0}
.types::-webkit-scrollbar{display:none}
.chip{padding:4px 10px;border-radius:6px;color:var(--mut);font-size:12px;cursor:pointer;user-select:none;white-space:nowrap;text-transform:capitalize}
.chip:hover{color:var(--fg)}.chip.on{background:var(--panel3);color:var(--fg)}
.ctl{display:flex;align-items:center;gap:6px;margin-left:auto;flex:none}
.sel{display:inline-flex;align-items:center;height:30px;border:1px solid var(--bd);border-radius:7px;background:var(--panel);padding-left:9px;font-size:12px;color:var(--mut)}
.sel:hover{border-color:var(--bd2)}
.sel select{appearance:none;-webkit-appearance:none;border:0;background:transparent;color:var(--fg);font-size:12px;height:100%;padding:0 22px 0 6px;cursor:pointer;max-width:170px;outline:none;
  background-image:linear-gradient(45deg,transparent 50%,var(--mut) 50%),linear-gradient(135deg,var(--mut) 50%,transparent 50%);background-position:calc(100% - 11px) 13px,calc(100% - 7px) 13px;background-size:4px 4px;background-repeat:no-repeat}
.sel select option{background:var(--panel);color:var(--fg)}
.viewt{display:inline-flex;padding:2px;border-radius:7px;border:1px solid var(--bd);background:var(--panel2)}
.viewb{width:28px;height:24px;border:0;border-radius:5px;background:transparent;color:var(--mut);cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.viewb.on{background:var(--panel3);color:var(--fg)}
.pop{position:fixed;min-width:180px;max-width:calc(100vw - 16px);background:var(--panel);border:1px solid var(--bd2);border-radius:9px;padding:4px;z-index:20;display:flex;flex-direction:column}
.pop[hidden]{display:none}
.pop button,.pop .mi{display:flex;align-items:center;gap:8px;width:100%;text-align:left;background:transparent;border:0;border-radius:6px;padding:7px 10px;font-size:12px;cursor:pointer;color:var(--fg);text-decoration:none}
.pop button:hover,.pop .mi:hover{background:var(--panel2)}
.pop .danger{color:var(--danger)}
.pop hr{border:0;border-top:1px solid var(--bd);margin:4px 2px}
.pop label{display:flex;flex-direction:column;gap:4px;padding:6px 10px;font-size:11px;color:var(--mut)}
.pop select{height:28px;border:1px solid var(--bd);border-radius:6px;background:var(--panel2);padding:0 6px;font-size:12px}
.grid{padding:20px 24px 40px;display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:18px 16px}
.card{position:relative;min-width:0;content-visibility:auto;contain-intrinsic-size:auto 250px}
.open{text-decoration:none;color:inherit;display:block}
.thumb{aspect-ratio:4/5;background:var(--panel2);border:1px solid var(--bd);border-radius:10px;display:flex;align-items:center;justify-content:center;overflow:hidden;transition:border-color .12s}
.card:hover .thumb{border-color:var(--bd2)}
.thumb img{width:100%;height:100%;object-fit:contain}
.card.tall .thumb img{object-fit:cover;object-position:top}
.card.wide .thumb img{object-fit:cover;object-position:left}
.ph,.noimg .thumb::after{color:var(--mut2);font-size:11px;text-transform:uppercase;letter-spacing:.08em}
.noimg .thumb::after{content:"no preview"}.noimg .thumb img{display:none}
.thumb.loading{background:linear-gradient(90deg,var(--panel2),var(--panel3),var(--panel2));background-size:200% 100%;animation:shim 1.2s linear infinite}
@keyframes shim{to{background-position:-200% 0}}
.meta{padding:8px 2px 0;display:flex;flex-direction:column;gap:1px;min-width:0}
.nm{font-weight:500;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-right:4px}
.sub{color:var(--mut);font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-transform:capitalize}
.proj{color:var(--mut2);font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.when{display:none;color:var(--mut2);font-size:11.5px}
.ops-t{position:absolute;top:8px;right:8px;width:28px;height:28px;border-radius:7px;border:1px solid var(--bd);background:var(--panel);color:var(--fg);cursor:pointer;opacity:0;transition:opacity .12s;display:flex;align-items:center;justify-content:center;z-index:2}
.card:hover .ops-t,.ops-t:focus-visible,.card.menu-open .ops-t{opacity:1}
.ops-t::before{content:'';width:2.5px;height:2.5px;border-radius:50%;background:currentColor;box-shadow:-4.5px 0 0 currentColor,4.5px 0 0 currentColor}
@media(hover:none){.ops-t{opacity:1}}
.card.saving{opacity:.55}
.card.justadded .thumb{animation:addglow 1.5s ease-out}
@keyframes addglow{0%,60%{border-color:var(--acc)}100%{border-color:var(--bd)}}
.empty{display:none;padding:80px 20px;text-align:center;color:var(--mut)}
body[data-view=list] .grid{grid-template-columns:1fr;gap:0;padding:8px 24px 40px}
body[data-view=list] .card{display:flex;align-items:center;border-bottom:1px solid var(--bd);padding:8px 0;contain-intrinsic-size:auto 61px}
body[data-view=list] .card .open{display:flex;align-items:center;gap:14px;flex:1;min-width:0}
body[data-view=list] .card .thumb{width:44px;height:44px;aspect-ratio:auto;flex:none;border-radius:6px}
body[data-view=list] .card .meta{padding:0;display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr) 90px;gap:16px;align-items:center;flex:1}
body[data-view=list] .card .when{display:block}
body[data-view=list] .ops-t{position:static;opacity:1;flex:none;margin-left:8px;border-color:transparent;background:transparent}
@media(max-width:760px){
.top{flex-wrap:wrap;gap:10px;padding:10px 14px}
h1{font-size:15px}.stat .sf{display:none}
.viewt{display:none}
.search{order:3;flex:1 0 100%;max-width:none;margin:0}
.acts{margin-left:auto}
.bar2{flex-direction:column;align-items:stretch;gap:8px;padding:0 14px 10px}
.ctl{margin-left:0;overflow-x:auto;scrollbar-width:none;flex:1 1 auto;-webkit-mask-image:linear-gradient(90deg,#000 88%,transparent);mask-image:linear-gradient(90deg,#000 88%,transparent);padding-right:24px}
.ctl::-webkit-scrollbar{display:none}
.sel select{max-width:130px;font-size:14px}
.grid{padding:14px;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px 10px}
body[data-view=list] .grid{padding:4px 14px 30px}
body[data-view=list] .card .meta{grid-template-columns:minmax(0,1fr);gap:0}
body[data-view=list] .card .proj,body[data-view=list] .card .when{display:none}
}`;
