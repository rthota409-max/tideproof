import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { Layers, AlertCircle } from "lucide-react";
import { fetchClaims, fetchGmwLayer } from "../api/client";
import type { AuthUser, ClaimSummary, GmwFeatureCollection, Verdict } from "../types/tideproof";
import { VERDICT_STYLES } from "../components/VerdictPill";
import { ClaimInspectorDrawer } from "../components/ClaimInspectorDrawer";

interface IntelligenceMapPageProps {
  onOpenVerification: (claimId: string) => void;
  user: AuthUser;
}

const VERDICT_FILTERS: Array<{ value: "ALL" | Verdict; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "CONSISTENT", label: "Consistent" },
  { value: "CONTRADICTED", label: "Contradicted" },
  { value: "NOT YET VERIFIABLE", label: "Not Yet Verifiable" },
  { value: "DISPUTED", label: "Disputed" },
];

const LIGHT_BASEMAP_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    "osm-light": {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "&copy; OpenStreetMap contributors",
    },
  },
  layers: [
    {
      id: "osm-light-layer",
      type: "raster",
      source: "osm-light",
      minzoom: 0,
      maxzoom: 19,
      paint: {
        "raster-saturation": -0.65,
        "raster-brightness-min": 0.18,
        "raster-contrast": -0.15,
      },
    },
  ],
};

export function IntelligenceMapPage({ onOpenVerification, user }: IntelligenceMapPageProps) {
  const isCommunity = user.role === "community_user";
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  const [claims, setClaims] = useState<ClaimSummary[]>([]);
  const [gmwData, setGmwData] = useState<GmwFeatureCollection | null>(null);
  const [selectedClaim, setSelectedClaim] = useState<ClaimSummary | null>(null);
  const [activeFilter, setActiveFilter] = useState<"ALL" | "REAL_S2" | Verdict>("ALL");
  const [showGmw, setShowGmw] = useState<boolean>(true);
  const [highlightOverlaps, setHighlightOverlaps] = useState<boolean>(true);
  const [offlineBasemap, setOfflineBasemap] = useState<boolean>(false);
  const [offlineGeoJson, setOfflineGeoJson] = useState<GeoJSON.FeatureCollection | null>(null);
  const [mapReady, setMapReady] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Load claims and GMW layer from FastAPI backend
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        setLoading(true);
        const [claimsRes, gmwRes, offlineRes] = await Promise.all([
          fetchClaims(),
          fetchGmwLayer(),
          fetch("/pichavaram_offline_basemap.geojson").then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ]);
        if (!cancelled) {
          setClaims(claimsRes.claims);
          setGmwData(gmwRes);
          if (offlineRes) setOfflineGeoJson(offlineRes as GeoJSON.FeatureCollection);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load spatial data");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredClaims = useMemo(() => {
    if (activeFilter === "ALL") return claims;
    if (activeFilter === "REAL_S2") {
      return claims.filter((c) => c.data_origin === "real_sentinel2");
    }
    return claims.filter((c) => c.verdict === activeFilter);
  }, [claims, activeFilter]);

  // Clear selected claim if it is filtered out of the active map view
  useEffect(() => {
    if (selectedClaim && !filteredClaims.some((c) => c.claim_id === selectedClaim.claim_id)) {
      setSelectedClaim(null);
    }
  }, [filteredClaims, selectedClaim]);

  const countsByVerdict = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: claims.length,
      REAL_S2: 0,
      CONSISTENT: 0,
      CONTRADICTED: 0,
      "NOT YET VERIFIABLE": 0,
      DISPUTED: 0,
    };
    for (const c of claims) {
      counts[c.verdict] = (counts[c.verdict] ?? 0) + 1;
      if (c.data_origin === "real_sentinel2") {
        counts.REAL_S2 += 1;
      }
    }
    return counts;
  }, [claims]);

  const totalAreaHa = useMemo(
    () => filteredClaims.reduce((acc, c) => acc + c.claimed_area_ha, 0),
    [filteredClaims]
  );

  const claimsGeoJson = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: filteredClaims.map((c) => {
        const isMine =
          !isCommunity ||
          c.owner_username === user.username ||
          c.proponent === user.organization;
        return {
          type: "Feature" as const,
          properties: {
            claim_id: c.claim_id,
            verdict: c.verdict,
            has_overlap: c.overlap_ids.length > 0,
            is_selected: selectedClaim?.claim_id === c.claim_id,
            is_mine: isMine,
            fill_color: isMine ? VERDICT_STYLES[c.verdict].mapFill : "#CBD5E1",
            fill_opacity: isMine ? 0.30 : 0.08,
            stroke_color: isMine ? VERDICT_STYLES[c.verdict].mapStroke : "#94A3B8",
          },
          geometry: c.geometry,
        };
      }),
    }),
    [filteredClaims, selectedClaim, isCommunity, user.username, user.organization]
  );

  // Initialize MapLibre GL JS
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: LIGHT_BASEMAP_STYLE,
      center: [79.787, 11.428],
      zoom: 13.1,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");

    map.on("load", () => {
      // Offline coastal basemap source & layers (fallback when tiles fail or toggled)
      map.addSource("offline-basemap", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer(
        {
          id: "offline-land-fill",
          type: "fill",
          source: "offline-basemap",
          filter: ["==", ["get", "kind"], "land"],
          paint: { "fill-color": "#F1F5F9" },
          layout: { visibility: "none" },
        },
        "osm-light-layer"
      );
      map.addLayer(
        {
          id: "offline-water-fill",
          type: "fill",
          source: "offline-basemap",
          filter: ["==", ["get", "kind"], "waterway"],
          paint: { "fill-color": "#E0F2FE" },
          layout: { visibility: "none" },
        },
        "osm-light-layer"
      );
      map.addLayer(
        {
          id: "offline-coast-line",
          type: "line",
          source: "offline-basemap",
          filter: ["==", ["get", "kind"], "coastline"],
          paint: { "line-color": "#94A3B8", "line-width": 1.5 },
          layout: { visibility: "none" },
        },
        "osm-light-layer"
      );

      // GMW baseline source & layers
      map.addSource("gmw-baseline", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "gmw-fill",
        type: "fill",
        source: "gmw-baseline",
        paint: {
          "fill-color": "#64748B",
          "fill-opacity": 0.1,
        },
      });
      map.addLayer({
        id: "gmw-outline",
        type: "line",
        source: "gmw-baseline",
        paint: {
          "line-color": "#475569",
          "line-width": 1.25,
          "line-dasharray": [3, 2],
        },
      });

      // Claims source & layers
      map.addSource("claims", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "claims-fill",
        type: "fill",
        source: "claims",
        paint: {
          "fill-color": ["get", "fill_color"],
          "fill-opacity": ["get", "fill_opacity"],
        },
      });
      map.addLayer({
        id: "claims-outline",
        type: "line",
        source: "claims",
        paint: {
          "line-color": ["get", "stroke_color"],
          "line-width": 1.5,
        },
      });
      map.addLayer({
        id: "claims-overlap-highlight",
        type: "line",
        source: "claims",
        filter: ["==", ["get", "has_overlap"], true],
        paint: {
          "line-color": "#5B21B6",
          "line-width": 2.5,
          "line-dasharray": [4, 2],
        },
      });
      map.addLayer({
        id: "claims-selected-outline",
        type: "line",
        source: "claims",
        filter: ["==", ["get", "is_selected"], true],
        paint: {
          "line-color": "#0F172A",
          "line-width": 2.75,
        },
      });

      map.on("mouseenter", "claims-fill", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "claims-fill", () => {
        map.getCanvas().style.cursor = "";
      });

      setMapReady(true);
    });

    map.on("error", (ev) => {
      if ((ev as { sourceId?: string }).sourceId === "osm-light") {
        setOfflineBasemap(true);
      }
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Wire polygon click handler with latest claims list
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const handleClick = (e: maplibregl.MapLayerMouseEvent) => {
      const feature = e.features?.[0];
      const claimId = feature?.properties?.claim_id as string | undefined;
      if (!claimId) return;
      const found = claims.find((c) => c.claim_id === claimId) ?? null;
      setSelectedClaim(found);
    };

    map.on("click", "claims-fill", handleClick);
    return () => {
      map.off("click", "claims-fill", handleClick);
    };
  }, [claims, mapReady]);

  // Sync GeoJSON data & layer visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const claimsSrc = map.getSource("claims") as maplibregl.GeoJSONSource | undefined;
    if (claimsSrc) {
      claimsSrc.setData(claimsGeoJson as unknown as GeoJSON.FeatureCollection);
    }

    const gmwSrc = map.getSource("gmw-baseline") as maplibregl.GeoJSONSource | undefined;
    if (gmwSrc && gmwData) {
      gmwSrc.setData(gmwData as unknown as GeoJSON.FeatureCollection);
    }

    const offlineSrc = map.getSource("offline-basemap") as maplibregl.GeoJSONSource | undefined;
    if (offlineSrc && offlineGeoJson) {
      offlineSrc.setData(offlineGeoJson);
    }

    map.setLayoutProperty("osm-light-layer", "visibility", offlineBasemap ? "none" : "visible");
    map.setLayoutProperty("offline-land-fill", "visibility", offlineBasemap ? "visible" : "none");
    map.setLayoutProperty("offline-water-fill", "visibility", offlineBasemap ? "visible" : "none");
    map.setLayoutProperty("offline-coast-line", "visibility", offlineBasemap ? "visible" : "none");

    map.setLayoutProperty("gmw-fill", "visibility", showGmw ? "visible" : "none");
    map.setLayoutProperty("gmw-outline", "visibility", showGmw ? "visible" : "none");
    map.setLayoutProperty(
      "claims-overlap-highlight",
      "visibility",
      highlightOverlaps ? "visible" : "none"
    );
  }, [claimsGeoJson, gmwData, offlineGeoJson, offlineBasemap, showGmw, highlightOverlaps, mapReady]);

  return (
    <div className="relative w-full h-[calc(100vh-56px)] bg-[#F8FAFC] overflow-hidden">
      {/* Map Canvas */}
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Top-Left Floating Layer & Filter Panel */}
      <section
        aria-label="Layers and Filters"
        className="absolute top-4 left-4 w-80 max-w-[calc(100vw-2rem)] bg-white/95 backdrop-blur-md border border-[#DDE3EA] rounded-2xl p-4 z-10 space-y-4 shadow-sm"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#1A73E8]" />
            <h1 className="text-sm font-semibold text-[#1F1F1F]">
              Pichavaram Corridor
            </h1>
          </div>
          <span className="text-[11px] font-medium text-[#5F6368] tabular-nums">
            {loading ? "Loading..." : `${filteredClaims.length} plots`}
          </span>
        </div>

        {/* Layer Toggles */}
        <div className="space-y-2 pt-1 border-t border-[#DDE3EA]">
          <label className="flex items-center justify-between text-xs text-[#5F6368] cursor-pointer select-none py-1">
            <span>Historical GMW Baseline (2020)</span>
            <input
              type="checkbox"
              checked={showGmw}
              onChange={(e) => setShowGmw(e.target.checked)}
              className="accent-[#1A73E8] w-3.5 h-3.5 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-[#5F6368] cursor-pointer select-none py-1">
            <span>Highlight Overlapping Claims</span>
            <input
              type="checkbox"
              checked={highlightOverlaps}
              onChange={(e) => setHighlightOverlaps(e.target.checked)}
              className="accent-[#1A73E8] w-3.5 h-3.5 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-[#5F6368] cursor-pointer select-none py-1">
            <span>Offline Basemap</span>
            <input
              type="checkbox"
              checked={offlineBasemap}
              onChange={(e) => setOfflineBasemap(e.target.checked)}
              className="accent-[#1A73E8] w-3.5 h-3.5 cursor-pointer"
            />
          </label>
        </div>

        {/* Verdict Filter Pills */}
        <div className="pt-2 border-t border-[#DDE3EA]">
          <p className="text-[11px] font-medium text-[#5F6368] uppercase tracking-wider mb-2">
            Filter by Verdict
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setActiveFilter("REAL_S2")}
              className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer tabular-nums ${
                activeFilter === "REAL_S2"
                  ? "bg-[#1A73E8] border-[#1A73E8] text-white"
                  : "bg-[#E8F0FE] border-[#D3E3FD] text-[#1A73E8] hover:bg-[#D3E3FD]"
              }`}
            >
              Real Sentinel-2 ({countsByVerdict.REAL_S2 ?? 0})
            </button>
            {VERDICT_FILTERS.map((f) => {
              const isActive = activeFilter === f.value;
              return (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setActiveFilter(f.value)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer tabular-nums ${
                    isActive
                      ? "bg-[#E8F0FE] border-[#1A73E8] text-[#1A73E8]"
                      : "bg-white border-[#DDE3EA] text-[#5F6368] hover:bg-[#F0F4F9]"
                  }`}
                >
                  {f.label} ({countsByVerdict[f.value] ?? 0})
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="p-2.5 rounded-xl bg-[#FCE8E6] border border-[#FAD2CF] text-xs text-[#C5221F] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Bottom-Left Compact Legend & Summary */}
      <div className="absolute bottom-4 left-4 bg-white/95 backdrop-blur-md border border-[#DDE3EA] rounded-2xl px-4 py-2.5 z-10 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#5F6368] shadow-sm">
        {(["CONSISTENT", "CONTRADICTED", "NOT YET VERIFIABLE", "DISPUTED"] as Verdict[]).map(
          (v) => (
            <span key={v} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-xs border"
                style={{
                  backgroundColor: VERDICT_STYLES[v].mapFill,
                  borderColor: VERDICT_STYLES[v].mapStroke,
                  opacity: 0.75,
                }}
              />
              <span>{VERDICT_STYLES[v].label}</span>
            </span>
          )
        )}
        <span className="inline-flex items-center gap-1.5">
          <span
            className="w-2.5 h-2.5 rounded-xs border border-dashed"
            style={{
              backgroundColor: "rgba(100, 116, 139, 0.10)",
              borderColor: "#475569",
            }}
          />
          <span>2020 GMW Forest</span>
        </span>
        <span className="text-[#CBD5E1]">|</span>
        <span className="tabular-nums font-medium text-[#0F172A]">
          {totalAreaHa.toFixed(1)} ha visible
        </span>
      </div>

      {/* Right-Side Inspector Drawer */}
      <ClaimInspectorDrawer
        claim={selectedClaim}
        onClose={() => setSelectedClaim(null)}
        onOpenVerification={onOpenVerification}
      />
    </div>
  );
}
