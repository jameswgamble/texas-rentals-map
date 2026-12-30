"use strict";
(() => {
const $ = (id) => document.getElementById(id);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = String(text);
  return e;
}
function button(text, active, onClick) {
  const b = el("button", "", text);
  b.type = "button";
  b.setAttribute("aria-pressed", String(!!active));
  b.addEventListener("click", onClick);
  return b;
}
function fail(message) {
  $("error").hidden = false;
  $("error").textContent = message;
}
const MODES = [
  {value:"A", label:"6 Astro areas"},
  {value:"C", label:"Within 90 min of Teacup"},
  {value:"all", label:"All areas"}
];
const METRICS = [
  {value:"short", label:"Growth 5 yr"},
  {value:"medium", label:"Growth 10 yr"},
  {value:"long", label:"Growth 25 yr"},
  {value:"momentum", label:"Economy"},
  {value:"dark", label:"Dark sky"},
  {value:"stance", label:"Data centers"}
];
const state = {kind:"Rent", mode:"A", iso:true, astro:true, area:false, metric:"medium", limit:20, selected:null, county:null};
let D, map, markers, countyLayer, isoLayer, astroLayer, teacupLayer;
const markerMap = new Map();

function kindOf(l) {
  const s = (l.br || "").trim().toLowerCase();
  if (["rent","for rent","rental"].includes(s)) return "rent";
  if (["buy","for sale","off market (was for sale)"].includes(s)) return "sale";
  if (!s && /^\s*\$[\d,]+(?:\.\d{1,2})?\s*(?:\/\s*(?:mo|month)|per month)\s*$/i.test(l.price || "")) return "rent";
  return "unclear";
}
function inArea(l, mode=state.mode) {
  if (mode === "A") return l.area !== null;
  if (mode === "C") return l.ts !== null && l.ts <= 5400;
  return true;
}
function matches(l, kind=state.kind, mode=state.mode) {
  return (kind === "All" || kindOf(l) === "rent") && inArea(l, mode);
}
function visible() {
  return D.listings.filter(l => matches(l)).sort((a,b) => (a.ts ?? Infinity) - (b.ts ?? Infinity));
}
function rent(l) {
  if (kindOf(l) !== "rent") return null;
  const m = (l.price || "").trim().match(/^\$([\d,]+(?:\.\d{1,2})?)\s*(?:\/\s*(?:mo|month)|per month)$/i);
  return m ? Number(m[1].replace(/,/g,"")) : null;
}
const money = n => "$" + Math.round(n).toLocaleString("en-US");
function driveTime(l) {
  if (l.ts === null) return "n/a";
  const m = Math.round(l.ts / 60);
  return m >= 60 ? Math.floor(m/60) + " hr " + (m%60) + " min" : m + " min";
}
function driveText(l) {
  return l.ts === null || l.tm === null ? "n/a" : driveTime(l) + " · " + l.tm.toFixed(1) + " mi";
}
function metricValue(c) {
  return state.metric === "stance" ? c.stance : c[state.metric];
}
function range() {
  const vals = D.counties.map(metricValue);
  return [Math.min(...vals), Math.max(...vals)];
}
function countyColor(c) {
  if (state.metric === "stance") {
    if (c.stance === "Opposed") return "#059669";
    if (c.stance === "Courting") return "#dc2626";
    return "#94a3b8";
  }
  const [lo,hi] = range();
  const t = hi > lo ? (metricValue(c)-lo)/(hi-lo) : .5;
  return "rgb(" + [Math.round(254+t*(30-254)),Math.round(240+t*(64-240)),Math.round(138+t*(175-138))].join(",") + ")";
}
const ll = p => [p[1],p[0]];
function colorOf(l) { return D.tabs[l.tab]?.color || "#2563EB"; }
function dot(color) {
  const d=el("span","dot"); d.style.background=color; return d;
}
function link(url,text) {
  const a=el("a","button",text);
  try {
    const u=new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    a.href=u.href;
  } catch { return null; }
  a.target="_blank"; a.rel="noopener noreferrer";
  return a;
}
function presence(layer,on) {
  if (on && !map.hasLayer(layer)) layer.addTo(map);
  if (!on && map.hasLayer(layer)) map.removeLayer(layer);
}
function fit() {
  let pts=[];
  if (state.mode === "all") {
    map.fitBounds([[D.bbox.south,D.bbox.west],[D.bbox.north,D.bbox.east]],{padding:[8,8],animate:false});
    return;
  }
  if (state.mode === "A") {
    pts=visible().map(l=>[l.lat,l.lng]);
    for (const a of D.areas) for(const t of a.towns) pts.push([t.lat,t.lng]);
  } else {
    pts=D.teacupOutline.flat().map(ll);
    pts.push([D.teacup.lat,D.teacup.lng]);
  }
  if(pts.length) map.fitBounds(L.latLngBounds(pts),{paddingTopLeft:[24,30],paddingBottomRight:[24,30],maxZoom:13,animate:false});
}
function change(kind,mode) {
  const changed=mode!==state.mode;
  state.kind=kind; state.mode=mode; state.limit=20; state.selected=null; state.county=null;
  if(changed && mode==="C") state.iso=true;
  render();
  if(changed) fit();
}
function icon(l) {
  const active=state.selected===l.id;
  return L.divIcon({
    className:"pin"+(kindOf(l)==="rent"?"":" sale")+(active?" active":""),
    html:'<span style="--pin:'+colorOf(l)+'"></span>',
    iconSize:[44,44],iconAnchor:[22,22]
  });
}
function renderControls(items) {
  $("kind-controls").replaceChildren(...["Rent","All"].map(k=>
    button((k==="Rent"?"Rentals Only":"All listings")+" ("+D.listings.filter(l=>matches(l,k,state.mode)).length+")",
      state.kind===k,()=>change(k,state.mode))
  ));
  $("mode-controls").replaceChildren(...MODES.map(m=>{
    const b=button("",state.mode===m.value,()=>change(state.kind,m.value));
    const sp=el("span","",m.label);
    sp.append(el("br"),document.createTextNode(String(D.listings.filter(l=>matches(l,state.kind,m.value)).length)));
    b.append(sp);return b;
  }));
  const rents=items.map(rent).filter(n=>n!==null);
  $("stats").textContent=items.length+(state.kind==="Rent"?" rental pins":" listing pins")+
    (state.kind==="Rent" && rents.length ? " · "+money(Math.min(...rents))+"/mo to "+money(Math.max(...rents))+"/mo · avg "+money(rents.reduce((a,b)=>a+b,0)/rents.length)+"/mo" : "");
  const note=$("mode-note");
  note.hidden=state.mode!=="C";
  note.textContent=items.length===0
    ? "No listings are within a 90-minute drive of Teacup Mountain with this filter. Tap All listings to check for-sale homes, or choose another area."
    : items.length+(items.length===1?" listing is":" listings are")+" within a 90-minute drive of Teacup Mountain."+
      (D.listings.some(l=>inArea(l,"A")&&inArea(l,"C"))?"":" None of the saved listings in the six Astro areas is that close.");
  $("toggle-iso").setAttribute("aria-pressed",String(state.iso));
  $("toggle-astro").setAttribute("aria-pressed",String(state.astro));
  $("toggle-area").setAttribute("aria-pressed",String(state.area));
  $("area-controls").hidden=!state.area;
  $("show-counties").hidden=!state.area;
  $("metrics").replaceChildren(...METRICS.map(m=>button(m.label,state.metric===m.value,()=>{
    state.metric=m.value;render();
  })));
  const legend=$("area-legend");
  legend.replaceChildren();
  if(state.metric==="stance"){
    const row=el("div","category-legend");
    for(const [color,text] of [["#059669","Opposed or restricting"],["#94a3b8","Neutral / none found"],["#dc2626","Courting"]]){
      const item=el("span","legend-item");
      const sw=el("span","swatch");sw.style.background=color;
      item.append(sw,document.createTextNode(text));row.append(item);
    }
    legend.append(row);
  }else{
    const [lo,hi]=range();
    const fmt=n=>["short","medium","long"].includes(state.metric)?n+"%":n+" / 5";
    const row=el("div","range");
    row.append(el("span","","Lower: "+fmt(lo)),el("span","","Higher: "+fmt(hi)));
    legend.append(el("div","gradient"),row);
    if(["short","medium","long"].includes(state.metric)) legend.append(el("div","","Base-case cumulative home-value growth. "));
  }
  legend.append(document.createTextNode("Tap a county for details."));
}
function renderCounties() {
  countyLayer.clearLayers();
  if(state.area){
    for(const c of D.counties){
      const active=state.county===c.name;
      const p=L.polygon([c.rings.map(r=>r.map(ll))],{
        pane:"counties",color:active?"#111827":"#334155",weight:active?2.6:1.2,
        fillColor:countyColor(c),fillOpacity:.52
      });
      p.on("click",e=>{L.DomEvent.stopPropagation(e);selectCounty(c.name);});
      p.addTo(countyLayer);
      const label=L.divIcon({className:"county-label",html:"",iconSize:[0,0]});
      const marker=L.marker([c.lat,c.lng],{icon:label,interactive:false,keyboard:false,pane:"countyLabels"});
      marker.on("add",()=>{
        const node=marker.getElement();
        if(node){
          const t=el("span","",c.name);
          t.style.position="absolute";t.style.transform="translate(-50%,-50%)";
          node.append(t);
        }
      });
      marker.addTo(countyLayer);
    }
  }
  presence(countyLayer,state.area);
  presence(isoLayer,state.iso);
  presence(astroLayer,state.astro);
  presence(teacupLayer,state.iso||state.mode==="C");
}
function closeDetail(){
  state.selected=null;state.county=null;renderSelection();
}
function selectListing(l,fromList=false){
  state.selected=l.id;state.county=null;renderSelection();
  if(fromList){
    $("map-wrap").scrollIntoView({behavior:"auto",block:"center"});
    const zoom=Math.max(map.getZoom(),12);
    map.setView([l.lat,l.lng],zoom,{animate:false});
    const offset=Math.min($("detail").offsetHeight,$("map").clientHeight*.75)/2;
    map.panBy([0,offset],{animate:false});
  }
  $("detail").focus({preventScroll:true});
}
function selectCounty(name){
  state.county=name;state.selected=null;renderSelection();
  $("detail").focus({preventScroll:true});
}
function updateMarkerIcons(){
  for(const l of D.listings){
    const m=markerMap.get(l.id);
    if(m){
      const node=m.getElement();
      if(node) node.classList.toggle("active",state.selected===l.id);
      m.setZIndexOffset(state.selected===l.id?1000:0);
    }
  }
}
function renderMarkers(items){
  markers.clearLayers();markerMap.clear();
  for(const l of items){
    const m=L.marker([l.lat,l.lng],{icon:icon(l),title:l.name+", "+l.price,alt:l.name+", "+l.price,keyboard:true});
    m.on("click",()=>selectListing(l));
    m.on("add",()=>{const n=m.getElement();if(n){n.setAttribute("aria-label",l.name+", "+l.price);n.setAttribute("role","button");}});
    m.addTo(markers);markerMap.set(l.id,m);
  }
}
function renderDetail(){
  const panel=$("detail");
  panel.replaceChildren();
  const l=D.listings.find(x=>x.id===state.selected);
  const c=state.area?D.counties.find(x=>x.name===state.county):null;
  panel.hidden=!l&&!c;
  if(!l&&!c)return;
  panel.tabIndex=-1;
  const head=el("div","detail-head"), titles=el("div");
  const close=el("button","close","×");close.type="button";close.setAttribute("aria-label","Close details");close.addEventListener("click",closeDetail);
  const body=el("div","detail-body");
  const add=(...parts)=>{const p=el("p");p.append(...parts.map(x=>typeof x==="string"?document.createTextNode(x):x));body.append(p);};
  if(l){
    titles.append(el("h3","",l.name),el("div","muted small",l.city+", TX · "+(D.tabs[l.tab]?.label||l.tab)));
    const price=el("div","price",l.price||"Price not listed");
    price.append(document.createTextNode(" "),el("span","",l.br));
    body.append(price);
    add((l.bb||"Beds/baths n/a")+" · "+(l.lot||"Lot n/a"));
    add("From Teacup: ",el("strong","",driveText(l)));
    add("Astro score: "+(l.astro||"n/a"));
    add("Flood zone: "+(l.fz?"Zone "+l.fz+(l.sfha?" (high flood risk)":""):"n/a")); if(l.notes)add(el("strong","",l.notes));
    if(l.details)add(l.details);
    const actions=el("div","actions");
    if(l.url){const a=link(l.url,"View listing");if(a)actions.append(a);}
    actions.append(link("https://www.google.com/maps/search/?api=1&query="+l.lat+","+l.lng,"Google Maps"));
    body.append(actions);
  }else{
    titles.append(el("h3","",c.name+" County"));
    add("Home-value growth, base case: 5 yr ",el("strong","",c.short+"%")," · 10 yr ",el("strong","",c.medium+"%")," · 25 yr ",el("strong","",c.long+"%"));
    add("Population growth, base case: 5 yr "+c.shortPop+"% · 10 yr "+c.mediumPop+"% · 25 yr "+c.longPop+"%");
    add("Jobs 2024–2025: "+c.jobs+"% · Economic momentum: "+c.momentum+" / 5");
    add("Typical home value: "+(c.zhvi===null?"n/a":money(c.zhvi))+" · Median rent: "+(c.rent===null?"n/a":money(c.rent)));
    add("Dark sky: "+c.dark+" / 5 · "+c.darkNote);
    add("Data centers: ",el("strong","",c.stance)," · "+c.dcNote);
    add("Drive to 7700 W Parmer Ln: "+c.drive+" min");
  }
  head.append(titles,close);panel.append(head,body);
}
function renderSelection(){
  updateMarkerIcons();renderCounties();renderDetail();
}
function renderList(items){
  $("list-title").textContent=(state.kind==="Rent"?"Rentals":"Listings")+" by drive time from Teacup";
  const cards=$("cards");cards.replaceChildren();
  if(!items.length)cards.append(el("p","muted","No matching listings in this view. Choose All listings or All areas."));
  for(const l of items.slice(0,state.limit)){
    const b=el("button","card");b.type="button";
    const main=el("span","card-main");
    main.append(el("span","card-title",l.name),el("span","card-sub",[l.city,l.price,l.bb].filter(Boolean).join(" · ")));
    const d=el("span","card-drive");
    d.append(el("strong","",driveTime(l)),el("span","muted",l.tm===null?"n/a":l.tm.toFixed(1)+" mi"));
    b.append(dot(colorOf(l)),main,d);
    b.addEventListener("click",()=>selectListing(l,true));
    cards.append(b);
  }
  const more=$("more");
  more.hidden=state.limit>=items.length;
  more.textContent="Show more ("+Math.max(0,items.length-state.limit)+" remaining)";
}
function renderLegends(items){
  $("tab-legend").replaceChildren(...Object.keys(D.tabs).filter(t=>items.some(l=>l.tab===t)).map(t=>{
    const item=el("span","item");
    item.append(dot(D.tabs[t].color),document.createTextNode(D.tabs[t].label+" ("+items.filter(l=>l.tab===t).length+")"));
    return item;
  }));
  $("astro-legend").hidden=!state.astro;
  $("astro-list").replaceChildren(...D.astroLines.map(a=>{
    const li=el("li"),line=el("span","line");
    line.style.borderColor=a.color;
    if(a.type==="caution")line.style.borderTopStyle="dashed";
    li.append(line,document.createTextNode(a.label));return li;
  }));
  $("area-description").textContent=state.mode==="A"
    ?"6 Astro areas: San Marcos, Buda/Kyle, Martindale, Dripping Springs/Driftwood, Lockhart, and Liberty Hill/Georgetown. Includes listings with one of these nine towns as their city, plus any listing within 10 straight-line miles of one of those town centers. No drive-time cutoff."
    :state.mode==="C"
    ?"Within 90 min of Teacup: listings anywhere in the saved set with a road drive time of 90 minutes or less from Teacup Mountain, Kimble County. This view ignores the six-area filter."
    :"All areas: every saved listing, subject to the rental filter.";
}
function render(){
  const items=visible();
  renderControls(items);renderMarkers(items);renderCounties();renderDetail();renderList(items);renderLegends(items);
  document.documentElement.style.scrollPaddingTop=document.querySelector(".topbar").offsetHeight+"px";
}
async function init(){
  try{
    const response=await fetch("./data.json");
    if(!response.ok)throw new Error("Map data could not be loaded.");
    D=await response.json();
    if(typeof L==="undefined")throw new Error("The map library could not be loaded. Please reload the page.");
    map=L.map("map",{zoomControl:false,scrollWheelZoom:true,zoomSnap:.5});
    for(const [name,z] of [["counties",410],["iso",420],["astro",430],["countyLabels",440]]){
      const pane=map.createPane(name);pane.style.zIndex=String(z);
      if(name==="iso"||name==="astro"||name==="countyLabels")pane.style.pointerEvents="none";
    }
    const street=L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{
      maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    });
    const satellite=L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",{
      maxZoom:19,attribution:"Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community"
    });
    street.addTo(map);
    L.control.zoom({position:"topright"}).addTo(map);
    const base=L.control({position:"topleft"});
    base.onAdd=()=>{
      const div=L.DomUtil.create("div","base-control");
      div.setAttribute("role","group");div.setAttribute("aria-label","Base map");
      const streetButton=button("Street",true,()=>choose(true));
      const satButton=button("Satellite",false,()=>choose(false));
      function choose(isStreet){
        presence(street,isStreet);presence(satellite,!isStreet);
        streetButton.setAttribute("aria-pressed",String(isStreet));
        satButton.setAttribute("aria-pressed",String(!isStreet));
      }
      div.append(streetButton,satButton);
      L.DomEvent.disableClickPropagation(div);L.DomEvent.disableScrollPropagation(div);
      return div;
    };
    base.addTo(map);
    const reset=L.control({position:"topright"});
    reset.onAdd=()=>{
      const div=L.DomUtil.create("div","map-control");
      const b=el("button","","Reset");b.type="button";b.setAttribute("aria-label","Reset map view");
      b.addEventListener("click",fit);div.append(b);
      L.DomEvent.disableClickPropagation(div);L.DomEvent.disableScrollPropagation(div);
      return div;
    };
    reset.addTo(map);

    countyLayer=L.layerGroup();
    isoLayer=L.layerGroup(D.teacupOutline.map(r=>L.polygon(r.map(ll),{pane:"iso",interactive:false,color:"#A21CAF",weight:2.5,fillColor:"#A855F7",fillOpacity:.13})));
    astroLayer=L.layerGroup(D.astroLines.map(a=>{
      const line=L.polyline(a.path.map(ll),{pane:"astro",interactive:false,color:a.color,weight:2.5,dashArray:a.type==="caution"?"6 4":null});
      return line;
    }));
    const tea=L.divIcon({className:"",html:'<div class="teacup"><span class="triangle"></span><span class="label">Teacup Mountain</span></div>',iconSize:[150,24],iconAnchor:[9,19]});
    teacupLayer=L.layerGroup([L.marker([D.teacup.lat,D.teacup.lng],{icon:tea,interactive:false,keyboard:false,zIndexOffset:-1000})]);
    markers=L.layerGroup().addTo(map);
    $("toggle-iso").addEventListener("click",()=>{state.iso=!state.iso;render();});
    $("toggle-astro").addEventListener("click",()=>{state.astro=!state.astro;render();});
    $("toggle-area").addEventListener("click",()=>{state.area=!state.area;state.county=null;render();});
    $("show-counties").addEventListener("click",()=>{
      map.fitBounds(L.latLngBounds(D.counties.flatMap(c=>c.rings.flat().map(ll))),{padding:[16,16],animate:false});
      $("map-wrap").scrollIntoView({block:"center"});
    });
    $("more").addEventListener("click",()=>{state.limit+=20;renderList(visible());});
    document.addEventListener("keydown",e=>{if(e.key==="Escape")closeDetail();});
    render();fit();
    window.addEventListener("resize",()=>{map.invalidateSize();document.documentElement.style.scrollPaddingTop=document.querySelector(".topbar").offsetHeight+"px";});
  }catch(e){
    fail(e.message||"Unable to load the map.");
    console.error(e);
  }
}
init();
})();