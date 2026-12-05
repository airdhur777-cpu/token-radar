// Token Radar's dashboard. Reads window.RADAR (data.js, written beside this page by main.ts)
// and renders three views plus a per-protocol detail: the ranked launch board (sortable,
// filterable by category, chain, watchlist membership and search), the protocols that already
// trade (shown apart, at the market's own values), and the method page that states the model.
// Hash routes: #/ the board, #/live, #/method, #/p/<slug> a protocol's detail, and the board's
// filters ride in the hash (#/?cat=Lending&wl=1) so any view can be linked or captured as-is.
// No fetch, no network: every byte rendered is already in data.js.
(function () {
  'use strict';

  var D = window.RADAR;
  var app = document.getElementById('app');
  if (!D || !app) return;

  var bySlug = {};
  D.rows.forEach(function (r) { bySlug[r.slug] = r; });

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function pct(n) {
    if (n === null || n === undefined) return '<span class="chains">n/a</span>';
    return '<span class="' + (n >= 0 ? 'pos' : 'neg') + '">' + (n >= 0 ? '+' : '') + n.toFixed(1) + '%</span>';
  }
  function ageText(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }
  function chainText(chains) {
    if (!chains || chains.length === 0) return '—';
    if (chains.length <= 2) return esc(chains.join(', '));
    return esc(chains[0]) + ' +' + (chains.length - 1);
  }

  // ---- masthead + footer -------------------------------------------------
  document.getElementById('mast-meta').innerHTML =
    'snapshot <b>' + esc(D.as_of) + '</b> · DefiLlama<br>' +
    '<b>' + D.counts.board + '</b> ranked · <b>' + D.counts.watchlist + '</b> watchlist · <b>' + D.counts.early + '</b> early<br>' +
    'model <b>' + esc(D.model_version) + '</b>';
  document.getElementById('foot').textContent =
    'Source: ' + D.source + '. A protocol here records no token on DefiLlama; that is not proof none exists. ' +
    'An implied value is this radar\u2019s own claim about a hypothetical launch, not a prediction that a token will be issued.';

  function setTab(view) {
    var links = document.querySelectorAll('#tabs a');
    for (var i = 0; i < links.length; i++) {
      if (links[i].getAttribute('data-view') === view) links[i].setAttribute('aria-current', 'page');
      else links[i].removeAttribute('aria-current');
    }
  }

  // ---- routing ------------------------------------------------------------
  function parseHash() {
    var h = window.location.hash.replace(/^#/, '') || '/';
    var q = {};
    var qi = h.indexOf('?');
    if (qi >= 0) {
      new URLSearchParams(h.slice(qi + 1)).forEach(function (v, k) { q[k] = v; });
      h = h.slice(0, qi);
    }
    return { path: h, q: q };
  }
  function boardHash(st) {
    var p = new URLSearchParams();
    if (st.q) p.set('q', st.q);
    if (st.cat !== 'all') p.set('cat', st.cat);
    if (st.chain !== 'all') p.set('chain', st.chain);
    if (st.wl) p.set('wl', '1');
    if (st.sort !== 'rank') { p.set('sort', st.sort); p.set('dir', String(st.dir)); }
    var s = p.toString();
    return '#/' + (s ? '?' + s : '');
  }

  // ---- board view -----------------------------------------------------------
  var SORTS = {
    rank: { label: 'Rank', get: function (r) { return r.rank; }, num: true },
    implied: { label: 'Implied value', get: function (r) { return r.implied_value_usd; }, num: true },
    tvl: { label: 'TVL', get: function (r) { return r.tvl_usd; }, num: true },
    change: { label: '7d %', get: function (r) { return r.change_7d === null ? -Infinity : r.change_7d; }, num: true },
    age: { label: 'Age', get: function (r) { return r.age_days === null ? -1 : r.age_days; }, num: true },
    multiple: { label: 'Mult.', get: function (r) { return r.model.category_multiple; }, num: true },
  };

  function boardState(q) {
    return {
      q: q.q || '',
      cat: q.cat || 'all',
      chain: q.chain || 'all',
      wl: q.wl === '1',
      sort: SORTS[q.sort] ? q.sort : 'rank',
      dir: (SORTS[q.sort] ? q.sort : 'rank') === 'rank' || q.dir === '1' ? 1 : -1,
    };
  }

  function renderBoard(q) {
    setTab('board');
    var st = boardState(q);
    var cats = [];
    var chains = [];
    D.rows.forEach(function (r) {
      if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
      r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
    });
    cats.sort(); chains.sort();

    var rows = D.rows.filter(function (r) {
      if (st.wl && !r.watchlist) return false;
      if (st.cat !== 'all' && r.category !== st.cat) return false;
      if (st.chain !== 'all' && r.chains.indexOf(st.chain) < 0) return false;
      if (st.q && (r.name + ' ' + r.slug).toLowerCase().indexOf(st.q.toLowerCase()) < 0) return false;
      return true;
    });
    var get = SORTS[st.sort].get;
    rows.sort(function (a, b) {
      var d = (get(a) - get(b)) * (st.sort === 'rank' ? 1 : st.dir);
      return d !== 0 ? d : a.rank - b.rank;
    });

    function th(key, label, cls) {
      var arrow = st.sort === key ? ' <span class="dir">' + (st.dir === 1 ? '▲' : '▼') + '</span>' : '';
      return '<th class="' + (cls || '') + '" data-sort="' + key + '">' + label + arrow + '</th>';
    }
    var body = rows.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' +
          '<span class="badge ' + (r.watchlist ? '' : 'early') + '">' + (r.watchlist ? 'watchlist' : 'early') + '</span>' +
          '<span class="pslug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="chains hide-s">' + chainText(r.chains) + '</td>' +
        '<td class="num">' + usd(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num hide-s">' + ageText(r.age_days) + '</td>' +
        '<td class="num hide-s">' + r.model.category_multiple.toFixed(2) + 'x</td>' +
        '<td class="num implied">' + usd(r.implied_value_usd) + '</td></tr>';
    }).join('');

    app.innerHTML =
      '<div class="strip">' +
        '<div class="stat"><div class="k">Ranked</div><div class="v">' + D.counts.board + '</div><div class="s">pre-token protocols</div></div>' +
        '<div class="stat"><div class="k">Watchlist</div><div class="v">' + D.counts.watchlist + '</div><div class="s">all covered, TVL ≥ ' + usd(D.floor_usd) + '</div></div>' +
        '<div class="stat"><div class="k">Early radar</div><div class="v">' + D.counts.early + '</div><div class="s">below the floor, found anyway</div></div>' +
        '<div class="stat"><div class="k">Top implied value</div><div class="v">' + usd(D.rows[0].implied_value_usd) + '</div><div class="s">' + esc(D.rows[0].name) + '</div></div>' +
        '<div class="stat"><div class="k">Median multiple</div><div class="v">' + D.model.global_multiple.toFixed(2) + 'x</div><div class="s">token value / TVL, ' + D.model.global_comps + ' traded</div></div>' +
      '</div>' +
      '<form class="controls" id="controls">' +
        '<div class="field"><label for="f-q">Search</label><input type="search" id="f-q" placeholder="name or slug" value="' + esc(st.q) + '"></div>' +
        '<div class="field"><label for="f-cat">Category</label><select id="f-cat"><option value="all">All categories</option>' +
          cats.map(function (c) { return '<option' + (st.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="f-chain">Chain</label><select id="f-chain"><option value="all">All chains</option>' +
          chains.map(function (c) { return '<option' + (st.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="f-sort">Sort by</label><select id="f-sort">' +
          Object.keys(SORTS).map(function (k) { return '<option value="' + k + '"' + (st.sort === k ? ' selected' : '') + '>' + SORTS[k].label + '</option>'; }).join('') + '</select></div>' +
        '<div class="field check"><input type="checkbox" id="f-wl"' + (st.wl ? ' checked' : '') + '><span>Watchlist only</span></div>' +
      '</form>' +
      '<p class="result-line">' + rows.length + ' of ' + D.counts.board + ' protocols · click a row for its detail and farm plan</p>' +
      (rows.length === 0 ? '<p class="empty">No protocol matches those filters.</p>' :
        '<table class="board"><thead><tr>' + th('rank', '#') + '<th>Protocol</th><th>Category</th>' +
        '<th class="hide-s">Chains</th>' + th('tvl', 'TVL', 'num') + th('change', '7d', 'num') +
        th('age', 'Age', 'num hide-s') + th('multiple', 'Mult.', 'num hide-s') + th('implied', 'Implied value', 'num') +
        '</tr></thead><tbody>' + body + '</tbody></table>');

    function apply() {
      var next = {
        q: document.getElementById('f-q').value.trim(),
        cat: document.getElementById('f-cat').value,
        chain: document.getElementById('f-chain').value,
        wl: document.getElementById('f-wl').checked,
        sort: document.getElementById('f-sort').value,
        dir: st.dir,
      };
      window.location.hash = boardHash(next);
    }
    var form = document.getElementById('controls');
    form.addEventListener('submit', function (e) { e.preventDefault(); });
    ['f-cat', 'f-chain', 'f-sort', 'f-wl'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', apply);
    });
    var search = document.getElementById('f-q');
    var timer = null;
    search.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var pos = search.selectionStart;
        apply();
        var again = document.getElementById('f-q');
        if (again) { again.focus(); again.setSelectionRange(pos, pos); }
      }, 250);
    });
    var heads = app.querySelectorAll('th[data-sort]');
    for (var i = 0; i < heads.length; i++) {
      heads[i].addEventListener('click', function () {
        var key = this.getAttribute('data-sort');
        var next = { q: st.q, cat: st.cat, chain: st.chain, wl: st.wl, sort: key, dir: st.sort === key ? -st.dir : -1 };
        if (key === 'rank') next.dir = 1;
        window.location.hash = boardHash(next);
      });
    }
    var trs = app.querySelectorAll('tr[data-slug]');
    for (var j = 0; j < trs.length; j++) {
      trs[j].addEventListener('click', function () {
        window.location.hash = '#/p/' + this.getAttribute('data-slug');
      });
    }
  }

  // ---- detail view ------------------------------------------------------------
  function renderDetail(slug) {
    setTab('board');
    var r = bySlug[slug];
    if (!r) { app.innerHTML = '<p class="empty">No ranked protocol named ' + esc(slug) + '.</p>'; return; }
    var m = r.model;
    var recomputed = Math.round(r.tvl_usd * m.category_multiple * m.growth_multiplier * m.maturity_multiplier);
    var comps = (D.comparables[r.category || 'Uncategorised'] || []).map(function (c) {
      return '<tr><td>' + esc(c.name) + (c.symbol ? ' <span class="pslug">' + esc(c.symbol) + '</span>' : '') + '</td>' +
        '<td class="num">' + usd(c.mcap_usd) + '</td><td class="num">' + usd(c.tvl_usd) + '</td><td class="num">' + c.ratio.toFixed(2) + 'x</td></tr>';
    }).join('');
    app.innerHTML =
      '<a class="back" href="#/">&larr; back to the board</a>' +
      '<div class="detail-head"><h2>' + esc(r.name) + '</h2>' +
        '<span class="rankline">rank #' + r.rank + ' of ' + D.counts.board + '</span>' +
        '<span class="badge ' + (r.watchlist ? '' : 'early') + '">' + (r.watchlist ? 'watchlist' : 'early radar') + '</span></div>' +
      '<p class="detail-sub">' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ') || 'no chain named') +
        ' · records no token on DefiLlama as of ' + esc(D.as_of) + '</p>' +
      '<div class="grid">' +
        '<div class="card"><div class="k">Implied launch value</div><div class="v">' + usd(r.implied_value_usd) + '</div><div class="s">the model\u2019s claim, not a forecast</div></div>' +
        '<div class="card"><div class="k">TVL</div><div class="v">' + usd(r.tvl_usd) + '</div><div class="s">snapshot figure</div></div>' +
        '<div class="card"><div class="k">TVL change, 7d</div><div class="v">' + (r.change_7d === null ? 'n/a' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</div><div class="s">growth factor ' + m.growth_multiplier.toFixed(2) + 'x</div></div>' +
        '<div class="card"><div class="k">Tokenless record</div><div class="v">' + ageText(r.age_days) + '</div><div class="s">listed ' + esc(r.listed_at || 'unknown') + ' · maturity ' + m.maturity_multiplier.toFixed(2) + 'x</div></div>' +
        '<div class="card"><div class="k">Category multiple</div><div class="v">' + m.category_multiple.toFixed(2) + 'x</div><div class="s">from ' + m.category_comps + ' traded comparable' + (m.category_comps === 1 ? '' : 's') + '</div></div>' +
      '</div>' +
      '<section class="panel"><h3>Why it ranks here</h3><p>' + esc(r.rationale) + '</p>' +
        '<p class="formula">implied = TVL ' + usd(r.tvl_usd) + ' x multiple ' + m.category_multiple.toFixed(2) +
        ' x growth ' + m.growth_multiplier.toFixed(2) + ' x maturity ' + m.maturity_multiplier.toFixed(2) +
        ' = ' + usd(recomputed) + ' (board: ' + usd(r.implied_value_usd) + ', exact before the factors were rounded for display)</p></section>' +
      (comps ? '<section class="panel"><h3>Traded comparables in ' + esc(r.category || 'its category') + '</h3>' +
        '<table class="mini"><thead><tr><th>Protocol</th><th class="num">Market cap</th><th class="num">TVL</th><th class="num">Value / TVL</th></tr></thead><tbody>' + comps + '</tbody></table></section>' : '') +
      '<section class="panel"><h3>Farm plan</h3><ol class="steps">' +
        r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></section>';
    window.scrollTo(0, 0);
  }

  // ---- live view ------------------------------------------------------------
  function renderLive() {
    setTab('live');
    var body = D.live.map(function (r) {
      return '<tr><td><span class="pname">' + esc(r.name) + '</span>' +
        (r.symbol ? '<span class="pslug">' + esc(r.symbol) + '</span>' : '') + '</td>' +
        '<td>' + esc(r.category || '—') + '</td><td class="chains hide-s">' + chainText(r.chains) + '</td>' +
        '<td class="num">' + usd(r.mcap_usd) + '</td><td class="num">' + usd(r.tvl_usd) + '</td>' +
        '<td class="num">' + (r.tvl_usd > 0 ? (r.mcap_usd / r.tvl_usd).toFixed(2) + 'x' : 'n/a') + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td></tr>';
    }).join('');
    app.innerHTML =
      '<p class="result-line">These protocols already trade: the radar never ranks them. Their market values are the ' +
      'evidence the board\u2019s category multiples are built from — the ' + D.model.global_comps + ' with both a market cap and TVL give a ' +
      'snapshot-wide median of ' + D.model.global_multiple.toFixed(2) + 'x TVL. Largest ' + D.live.length + ' by market cap:</p>' +
      '<table class="board"><thead><tr><th>Protocol</th><th>Category</th><th class="hide-s">Chains</th>' +
      '<th class="num">Market cap</th><th class="num">TVL</th><th class="num">Value / TVL</th><th class="num">7d</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table>';
  }

  // ---- method view ------------------------------------------------------------
  function renderMethod() {
    setTab('method');
    var m = D.model;
    var anchorRows = D.anchors.map(function (a) {
      return '<tr><td>' + esc(a.category) + '</td><td class="num">' + a.comps + '</td>' +
        '<td class="num">' + a.raw_median.toFixed(2) + 'x</td><td class="num">' + a.multiple.toFixed(2) + 'x</td></tr>';
    }).join('');
    app.innerHTML =
      '<div class="method"><h2>How the value is derived</h2>' +
      '<p>The board answers one question: <b>if this protocol issued a token today, with its record ' +
      'exactly as the snapshot shows it, what would that token be worth?</b> It does not predict whether ' +
      'or when a token comes. Every input is a figure in the sealed DefiLlama snapshot of ' + esc(D.as_of) +
      '; no protocol name is ever special-cased, and the same function prices every row.</p>' +
      '<h3>1 · The category anchor</h3>' +
      '<p>Protocols whose token already trades reveal what the market pays for a dollar of TVL in their ' +
      'category: <code>ratio = mcap_usd / tvl_usd</code>. A category\u2019s multiple is the median ratio of its ' +
      'traded protocols, shrunk toward the snapshot-wide median (' + m.global_multiple.toFixed(2) + 'x across ' +
      m.global_comps + ' protocols) with a prior weight of ' + m.prior_weight + ' phantom comparables, then clamped to ' +
      '[' + m.multiple_min.toFixed(2) + ', ' + m.multiple_max.toFixed(2) + ']. One wild comparable barely moves an ' +
      'anchor; fifteen speak for themselves. A category with no traded protocol is priced on the global median.</p>' +
      '<h3>2 · Growth</h3>' +
      '<p><code>growth factor = 1 + ' + m.growth_weight + ' x clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100</code>. ' +
      'A protocol adding TVL is worth more than one bleeding it, but one week never doubles a launch value. ' +
      'Where DefiLlama reports no change, growth is neutral.</p>' +
      '<h3>3 · Maturity</h3>' +
      '<p><code>maturity factor = ' + m.maturity_base + ' + ' + (1 - m.maturity_base).toFixed(2) + ' x min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + '</code>. ' +
      'A protocol that has run longer with no token has a record a launch can be priced on, so the factor ramps ' +
      'from ' + m.maturity_base.toFixed(2) + ' for a brand-new listing to 1.00 at four years. No listing day: a two-year record is assumed.</p>' +
      '<p class="formula">implied_value_usd = round(TVL x category multiple x growth factor x maturity factor)</p>' +
      '<h3>Coverage</h3>' +
      '<p>The board ranks all ' + D.counts.watchlist + ' watchlist protocols — DefiLlama records of no token at or above the ' +
      usd(D.floor_usd) + ' TVL floor — plus ' + D.counts.early + ' early protocols below and beside that floor that also record ' +
      'no token. Wrapped, staked, bridged and exchange products of a tokenised protocol are never ranked: they are not ' +
      'launches of their own. Neither are versioned pools of another protocol. Protocols that already trade are shown ' +
      'apart, at market value, on the Already trading view.</p>' +
      '<p class="note">Say a protocol <i>records</i> no token, never that it has none: DefiLlama\u2019s record can lag a launch, ' +
      'and a board that confuses the two misleads its reader. Each row\u2019s detail page shows the comparables and the ' +
      'arithmetic behind its number, so any rank can be checked by hand.</p>' +
      '<h3>Category anchors in this snapshot</h3><div class="scroll-x">' +
      '<table class="mini"><thead><tr><th>Category</th><th class="num">Traded comparables</th><th class="num">Raw median</th><th class="num">Multiple used</th></tr></thead>' +
      '<tbody>' + anchorRows + '</tbody></table></div></div>';
  }

  function route() {
    var r = parseHash();
    if (r.path === '/live') renderLive();
    else if (r.path === '/method') renderMethod();
    else if (r.path.indexOf('/p/') === 0) renderDetail(decodeURIComponent(r.path.slice(3)));
    else renderBoard(r.q);
  }
  window.addEventListener('hashchange', route);
  route();
})();
