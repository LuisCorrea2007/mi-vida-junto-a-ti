import "@/detail-center.css";
import { useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CalendarClock, Check, ChevronRight, Gift, Heart, HeartHandshake,
  Mail, Music2, Search, Sparkles, X,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  DETAIL_INTENTS, filterDetails, recommendedDetail, type DetailFilter,
} from "@/lib/detail-center";

const detailIcons = {
  "/cartas": Mail,
  "/cupones": Gift,
  "/cumplidos": Heart,
  "/sorpresas": Sparkles,
  "/dedicatorias": Music2,
  "/promesas": HeartHandshake,
};
const intentIcons = {
  affection: Heart,
  experience: Gift,
  commitment: HeartHandshake,
  future: Sparkles,
};

/** One intent-based entry to the existing six features. It does not fetch
 * details, write, send, schedule, or persist the search. */
export function DetailCenter() {
  const [intent, setIntent] = useState<DetailFilter>("all");
  const [query, setQuery] = useState("");
  const id = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const results = filterDetails(intent, query);
  const recommended = recommendedDetail(intent, results);
  const reset = () => { setIntent("all"); setQuery(""); searchRef.current?.focus(); };
  const clearSearch = () => { setQuery(""); searchRef.current?.focus(); };

  return (
    <section className="detail-center surface" aria-labelledby={id + "-title"}>
      <header className="detail-center-header">
        <span className="detail-center-mark" aria-hidden="true"><Gift size={23} /></span>
        <div>
          <p className="detail-center-kicker">Pequeños gestos, grandes recuerdos</p>
          <h2 id={id + "-title"}>Detalles de amor</h2>
          <p className="text-muted-foreground">Encuentra el gesto que quieres compartir. Elige una intención o explora las seis formas de sorprenderse.</p>
        </div>
      </header>

      <div className="detail-center-body">
        <div className="detail-center-chooser">
          <div className="detail-center-intent-heading">
            <h3>¿Qué quieres hacer hoy?</h3>
            <button type="button" className="detail-center-all" aria-pressed={intent === "all"} onClick={() => setIntent("all")}>
              {intent === "all" && <Check size={16} aria-hidden="true" />}
              <span>Todos</span>
            </button>
          </div>
          <div className="detail-intent-grid" role="group" aria-label="Intención del detalle">
            {DETAIL_INTENTS.map((option) => {
              const Icon = intentIcons[option.id];
              const selected = intent === option.id;
              return (
                <button key={option.id} type="button" className="detail-intent" aria-pressed={selected} onClick={() => setIntent(option.id)}>
                  <Icon size={19} aria-hidden="true" />
                  <span>{option.label}</span>
                  {selected && <Check size={16} className="detail-intent-check" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          <p className="detail-center-note">Tú decides cuándo crear o enviar cada detalle. Aquí solo eliges una sección.</p>
        </div>

        <div className="detail-center-results">
          <label htmlFor={id + "-search"}>Buscar tipo de detalle</label>
          <div className="detail-center-search">
            <Search size={18} aria-hidden="true" />
            <Input ref={searchRef} id={id + "-search"} inputMode="search" value={query} maxLength={120} placeholder="Ej. carta, cupón, sorpresa" onChange={(event) => setQuery(event.target.value)} />
            {query && <button type="button" aria-label="Limpiar búsqueda" className="detail-center-clear" onClick={clearSearch}><X size={18} aria-hidden="true" /></button>}
          </div>
          <p className="detail-center-count" role="status" aria-live="polite">{results.length === 1 ? "1 tipo de detalle" : results.length + " tipos de detalle"}</p>
          {results.length === 0 ? (
            <div className="detail-center-empty">
              <Search size={24} aria-hidden="true" />
              <h3>No encontramos un tipo de detalle</h3>
              <p>Prueba con otra palabra o explora todas las opciones.</p>
              <button type="button" className="detail-center-all" onClick={reset}>Ver los seis detalles</button>
            </div>
          ) : (
            <ul className="detail-center-list">
              {results.map((item) => {
                const Icon = detailIcons[item.to];
                const rowId = id + "-" + item.to.slice(1);
                return (
                  <li key={item.to}>
                    <Link className="detail-center-link" to={item.to} aria-label={item.label} aria-describedby={item.to === recommended ? rowId + " " + rowId + "-hint" : rowId} data-recommended={item.to === recommended ? "true" : undefined}>
                      <span className="detail-center-icon" aria-hidden="true"><Icon size={20} /></span>
                      <span className="detail-center-copy">
                        <span className="detail-center-link-title">{item.label}</span>
                        <span id={rowId}>{item.description}</span>
                        {item.to === recommended && <span className="detail-center-suggestion" id={rowId + "-hint"}><Check size={15} aria-hidden="true" /> Buena opción para tu intención</span>}
                      </span>
                      <ChevronRight size={18} className="detail-center-arrow" aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <Link className="detail-center-scheduled" to="/notas">
        <CalendarClock size={22} aria-hidden="true" />
        <span><strong>Una nota para una fecha especial</strong><small>En Notas, elige «Para una fecha» para preparar un mensaje privado.</small></span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>
    </section>
  );
}
