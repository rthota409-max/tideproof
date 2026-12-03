import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { MousePointerClick, Pentagon, RotateCcw, Undo2 } from "lucide-react";
import type { ClaimSummary } from "../types/tideproof";

interface MapAreaPickerProps {
  centerLat: number;
  centerLon: number;
  areaHa: number;
  existingClaims: ClaimSummary[];
  drawnGeometry: Record<string, unknown> | null;
  onCenterChange: (lat: number, lon: number) => void;
  onDrawnPolygonChange: (
    geometry: Record<string, unknown> | null,
    computedAreaHa?: number,
    centroid?: [number, number],
  ) => void;
}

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
        "raster-saturation": -0.6,
        "raster-brightness-min": 0.15,
        "raster-contrast": -0.1,
      },
    },
  ],
};

function computePolygonAreaHa(coords: [number, number][]): number {
  if (coords.length < 3) return 0;
  const meanLat = coords.reduce((acc, c) => acc + c[1], 0) / coords.length;
  const mPerDegLon = 111_320 * Math.cos((meanLat * Math.PI) / 180);
  const mPerDegLat = 110_574;

  let area2 = 0;
  for (let i = 0; i < coords.length; i++) {
    const [lon1, lat1] = coords[i];
    const [lon2, lat2] = coords[(i + 1) % coords.length];
    const x1 = lon1 * mPerDegLon;
    const y1 = lat1 * mPerDegLat;
    const x2 = lon2 * mPerDegLon;
    const y2 = lat2 * mPerDegLat;
    area2 += x1 * y2 - x2 * y1;
  }
  return Math.round((Math.abs(area2) / 2 / 10_000) * 100) / 100;
}

function buildOctagonPreview(lon: number, lat: number, areaHa: number): GeoJSON.Polygon {
  const safeArea = Math.max(0.2, isFinite(areaHa) ? areaHa : 4.0);
  const rMeters = Math.sqrt((safeArea * 10_000) / Math.PI);
  const rx = rMeters / (111_320 * Math.cos((lat * Math.PI) / 180));
  const ry = rMeters / 110_574;
  const ring: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const angle = (i * 2 * Math.PI) / 8;
    ring.push([
      Number((lon + rx * Math.cos(angle)).toFixed(6)),
      Number((lat + ry * Math.sin(angle)).toFixed(6)),
    ]);
  }
  ring.push(ring[0]);
  return { type: "Polygon", coordinates: [ring] };
}

export function MapAreaPicker({
  centerLat,
  centerLon,
  areaHa,
  existingClaims,
  drawnGeometry,
  onCenterChange,
  onDrawnPolygonChange,
}: MapAreaPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mode, setMode] = useState<"center" | "draw">(drawnGeometry ? "draw" : "center");
  const [vertices, setVertices] = useState<[number, number][]>([]);
  const modeRef = useRef<"center" | "draw">(mode);
  modeRef.current = mode;

  const existingCollection = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: "FeatureCollection",
      features: existingClaims.map((c) => ({
        type: "Feature" as const,
        properties: { claim_id: c.claim_id },
        geometry: c.geometry as unknown as GeoJSON.Geometry,
      })),
    }),
    [existingClaims],
  );

  const previewCollection = useMemo<GeoJSON.FeatureCollection>(() => {
    const features: GeoJSON.Feature[] = [];
    if (mode === "draw") {
      if (vertices.length >= 3) {
        const ring = [...vertices, vertices[0]];
        features.push({
          type: "Feature",
          properties: { kind: "preview" },
          geometry: { type: "Polygon", coordinates: [ring] },
        });
      } else if (vertices.length === 2) {
        features.push({
          type: "Feature",
          properties: { kind: "line" },
          geometry: { type: "LineString", coordinates: vertices },
        });
      }
      for (const pt of vertices) {
        features.push({
          type: "Feature",
          properties: { kind: "vertex" },
          geometry: { type: "Point", coordinates: pt },
        });
      }
    } else {
      features.push({
        type: "Feature",
        properties: { kind: "preview" },
        geometry: buildOctagonPreview(centerLon, centerLat, areaHa),
      });
      features.push({
        type: "Feature",
        properties: { kind: "vertex" },
        geometry: { type: "Point", coordinates: [centerLon, centerLat] },
      });
    }
    return { type: "FeatureCollection", features };
  }, [mode, vertices, centerLat, centerLon, areaHa]);

  // Keep parent synced when vertices change in draw mode
  useEffect(() => {
    if (mode !== "draw") return;
    if (vertices.length >= 3) {
      const ring = [...vertices, vertices[0]];
      const geom: Record<string, unknown> = {
        type: "Polygon",
        coordinates: [ring],
      };
      const computedArea = Math.max(0.1, computePolygonAreaHa(vertices));
      const cLon = Number(
        (vertices.reduce((s, p) => s + p[0], 0) / vertices.length).toFixed(4),
      );
      const cLat = Number(
        (vertices.reduce((s, p) => s + p[1], 0) / vertices.length).toFixed(4),
      );
      onDrawnPolygonChange(geom, computedArea, [cLon, cLat]);
    } else {
      onDrawnPolygonChange(null);
    }
  }, [vertices, mode]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: LIGHT_BASEMAP_STYLE,
      center: [centerLon || 79.7865, centerLat || 11.4295],
      zoom: 13,
      attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    map.on("load", () => {
      map.addSource("existing-plots", {
        type: "geojson",
        data: existingCollection,
      });
      map.addLayer({
        id: "existing-plots-fill",
        type: "fill",
        source: "existing-plots",
        paint: {
          "fill-color": "#94A3B8",
          "fill-opacity": 0.2,
        },
      });
      map.addLayer({
        id: "existing-plots-line",
        type: "line",
        source: "existing-plots",
        paint: {
          "line-color": "#64748B",
          "line-width": 1,
        },
      });

      map.addSource("picker-preview", {
        type: "geojson",
        data: previewCollection,
      });
      map.addLayer({
        id: "picker-preview-fill",
        type: "fill",
        source: "picker-preview",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: {
          "fill-color": "#0F766E",
          "fill-opacity": 0.28,
        },
      });
      map.addLayer({
        id: "picker-preview-line",
        type: "line",
        source: "picker-preview",
        filter: ["in", ["geometry-type"], ["literal", ["Polygon", "LineString"]]],
        paint: {
          "line-color": "#0F766E",
          "line-width": 2.2,
        },
      });
      map.addLayer({
        id: "picker-preview-points",
        type: "circle",
        source: "picker-preview",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 4.5,
          "circle-color": "#FFFFFF",
          "circle-stroke-width": 2,
          "circle-stroke-color": "#0F766E",
        },
      });
    });

    map.on("click", (e) => {
      const lng = Number(e.lngLat.lng.toFixed(5));
      const lat = Number(e.lngLat.lat.toFixed(5));
      if (modeRef.current === "draw") {
        setVertices((prev) => [...prev, [lng, lat]]);
      } else {
        onCenterChange(lat, lng);
      }
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("picker-preview") as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(previewCollection);
  }, [previewCollection]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("existing-plots") as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(existingCollection);
  }, [existingCollection]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-[#CBD5E1] bg-white p-0.5">
          <button
            type="button"
            onClick={() => {
              setMode("center");
              setVertices([]);
              onDrawnPolygonChange(null);
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
              mode === "center"
                ? "bg-[#0F766E] text-white"
                : "text-[#475569] hover:text-[#0F172A]"
            }`}
          >
            <MousePointerClick className="w-3 h-3" />
            <span>Click Center on Map</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("draw")}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
              mode === "draw"
                ? "bg-[#0F766E] text-white"
                : "text-[#475569] hover:text-[#0F172A]"
            }`}
          >
            <Pentagon className="w-3 h-3" />
            <span>Draw Boundary on Map</span>
          </button>
        </div>

        {mode === "draw" && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={vertices.length === 0}
              onClick={() => setVertices((prev) => prev.slice(0, -1))}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#CBD5E1] bg-white text-[11px] text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
            >
              <Undo2 className="w-3 h-3" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              disabled={vertices.length === 0}
              onClick={() => {
                setVertices([]);
                onDrawnPolygonChange(null);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#CBD5E1] bg-white text-[11px] text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Clear</span>
            </button>
          </div>
        )}
      </div>

      <div
        ref={containerRef}
        className="w-full h-56 rounded-md border border-[#CBD5E1] overflow-hidden cursor-crosshair"
      />

      <p className="text-[11px] text-[#64748B]">
        {mode === "draw"
          ? vertices.length < 3
            ? `Click ${3 - vertices.length} more corner point(s) on the map to form your plot boundary (grey polygons show existing plots).`
            : `Custom boundary drawn (${vertices.length} vertices, ~${areaHa} ha). Area updated automatically.`
          : "Click anywhere on the map to position your plot center, or use a coastal preset below."}
      </p>
    </div>
  );
}
