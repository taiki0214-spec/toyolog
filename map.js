// 地図の描画。APIキーがあれば Google Maps、なければ国土地理院の地図で同じ操作ができる。
(function () {
  const key = (window.TOYOLOG || {}).googleMapsKey || "";
  const COLOR = { A: "#DC426A", B: "#B87A12", C: "#7A6C73" };
  const JP = { lat: 36.2, lng: 138.2 };
  let failed = false;
  window.gm_authFailure = () => { failed = true; window.dispatchEvent(new Event("gmapfail")); };
  let loading;
  const script = src => new Promise((ok, ng) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = ng; document.head.append(s); });
  const loadGoogle = () => loading ||= new Promise((ok, ng) => {
    window.__gm = ok;
    script(`https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&language=ja&region=JP&loading=async&callback=__gm`).catch(ng);
    setTimeout(ng, 12000);
  }).then(() => script("vendor/gmarkerclusterer.js"));

  async function google_(el, onPick) {
    await loadGoogle();
    const G = google.maps;
    const map = new G.Map(el, { center: JP, zoom: 5, disableDefaultUI: true, zoomControl: matchMedia("(min-width:800px)").matches, gestureHandling: "greedy", clickableIcons: false, styles: [{ featureType: "poi.business", stylers: [{ visibility: "off" }] }] });
    const icon = (s, on) => ({ path: "M0 0C-2-6-9-10-9-17a9 9 0 0 1 18 0C9-10 2-6 0 0z", fillColor: COLOR[s.fit], fillOpacity: s.gl ? .6 : 1, strokeColor: on ? "#2B1620" : "#fff", strokeWeight: on ? 3 : 1.5, scale: on ? 1.5 : 1.15 });
    let cl, cur, me, marks = [];
    return {
      name: "google",
      set(shops, fit) {
        cl?.clearMarkers(); cur = null;
        marks = shops.map(s => { const m = new G.Marker({ position: { lat: s.la, lng: s.ln }, icon: icon(s), title: s.n }); m.s = s; m.addListener("click", () => { this.focus(m, s); onPick(s); }); return m; });
        cl = new markerClusterer.MarkerClusterer({ map, markers: marks, renderer: { render: ({ count, position }) => new G.Marker({ position, label: { text: String(count), color: "#fff", fontWeight: "700", fontSize: "13px" }, icon: { path: G.SymbolPath.CIRCLE, scale: 15 + Math.min(12, Math.log2(count) * 1.6), fillColor: "#DC426A", fillOpacity: .92, strokeColor: "#fff", strokeWeight: 2 }, zIndex: 1000 + count }) } });
        if (fit && shops.length) { const b = new G.LatLngBounds(); shops.forEach(s => b.extend({ lat: s.la, lng: s.ln })); map.fitBounds(b, 40); }
      },
      focus(m, s) { cur?.setIcon(icon(cur.s)); cur = m; m.setIcon(icon(s, true)); },
      show(s) { map.panTo({ lat: s.la, lng: s.ln }); if (map.getZoom() < 16) map.setZoom(17); const m = marks.find(m => m.s.id === s.id); if (m) this.focus(m, s); },
      locate(p) { me?.setMap(null); me = new G.Marker({ map, position: p, zIndex: 9999, icon: { path: G.SymbolPath.CIRCLE, scale: 8, fillColor: "#2F6FDE", fillOpacity: 1, strokeColor: "#fff", strokeWeight: 3 } }); map.panTo(p); map.setZoom(16); },
      bounds() { const b = map.getBounds(); return s => !b || b.contains({ lat: s.la, lng: s.ln }); },
      center() { const c = map.getCenter(); return { lat: c.lat(), lng: c.lng() }; },
      onMove(f) { map.addListener("idle", f); },
      destroy() { cl?.clearMarkers(); },
    };
  }

  function leaflet_(el, onPick) {
    const map = L.map(el, { zoomControl: false, attributionControl: true }).setView(JP, 5);
    if (matchMedia("(min-width:800px)").matches) L.control.zoom({ position: "bottomright" }).addTo(map);
    L.tileLayer("https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png", { maxZoom: 19, maxNativeZoom: 18, attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院</a>' }).addTo(map);
    const icon = (s, on) => L.divIcon({ className: "", iconSize: [30, 38], iconAnchor: [15, 36], html: `<svg class="pin${on ? " on" : ""}" viewBox="-11 -28 22 30" width="30" height="38"><path d="M0 0C-2-6-9-10-9-17a9 9 0 0 1 18 0C9-10 2-6 0 0z" fill="${COLOR[s.fit]}" fill-opacity="${s.gl ? .62 : 1}" stroke="${on ? "#2B1620" : "#fff"}" stroke-width="${on ? 2.4 : 1.5}"/></svg>` });
    let group, cur, me, marks = new Map();
    return {
      name: "gsi",
      set(shops, fit) {
        group?.remove(); marks = new Map(); cur = null;
        group = L.markerClusterGroup({ maxClusterRadius: 46, showCoverageOnHover: false, chunkedLoading: true, iconCreateFunction: c => { const n = c.getChildCount(), d = 32 + Math.min(24, Math.log2(n) * 3.4); return L.divIcon({ className: "", iconSize: [d, d], html: `<span class="clus" style="width:${d}px;height:${d}px">${n}</span>` }); } });
        group.addLayers(shops.map(s => { const m = L.marker([s.la, s.ln], { icon: icon(s), title: s.n, alt: s.n }); m.s = s; m.on("click", () => { this.focus(m, s); onPick(s); }); marks.set(s.id, m); return m; }));
        map.addLayer(group);
        if (fit && shops.length) map.fitBounds(L.latLngBounds(shops.map(s => [s.la, s.ln])), { padding: [30, 30], maxZoom: 17 });
      },
      focus(m, s) { cur?.setIcon(icon(cur.s)); cur = m; m.setIcon(icon(s, true)); },
      show(s) { const m = marks.get(s.id); if (m) group.zoomToShowLayer(m, () => { map.panTo([s.la, s.ln]); this.focus(m, s); }); else map.setView([s.la, s.ln], 17); },
      locate(p) { me?.remove(); me = L.circleMarker(p, { radius: 9, color: "#fff", weight: 3, fillColor: "#2F6FDE", fillOpacity: 1 }).addTo(map); map.setView(p, 16); },
      bounds() { const b = map.getBounds(); return s => b.contains([s.la, s.ln]); },
      center() { return map.getCenter(); },
      onMove(f) { map.on("moveend", f); },
      destroy() { map.remove(); },
    };
  }
  window.ShopMap = {
    hasKey: !!key, COLOR,
    async create(el, onPick) {
      if (key && !failed) {
        try { return await google_(el, onPick); } catch (e) { console.warn("Google Maps を読み込めません", e); el.replaceChildren(); }
      }
      return leaflet_(el, onPick);
    },
  };
})();
