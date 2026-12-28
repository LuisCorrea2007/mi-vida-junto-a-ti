import { CalendarHeart, Heart, Images, NotebookPen, Sparkles } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";

export function EntryArt({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? "entry-art entry-art-compact" : "entry-art"} aria-hidden="true">
      <div className="entry-orbit entry-orbit-one" />
      <div className="entry-orbit entry-orbit-two" />
      <div className="entry-orbit entry-orbit-three" />
      <div className="entry-sample entry-sample-note">
        <span className="entry-sample-icon">
          <NotebookPen size={19} />
        </span>
        <div>
          <small>Un detalle</small>
          <strong>Algo bonito para ti</strong>
        </div>
      </div>
      <div className="entry-emblem">
        <BrandMark size={124} />
      </div>
      <div className="entry-sample entry-sample-plan">
        <span className="entry-sample-icon">
          <CalendarHeart size={20} />
        </span>
        <div>
          <small>Próxima aventura</small>
          <strong>Una tarde juntos</strong>
        </div>
        <Heart className="entry-mini-heart" size={17} />
      </div>
      <div className="entry-sample entry-sample-memory">
        <span className="entry-memory-art">
          <Images size={28} />
        </span>
        <small>Nuestros recuerdos</small>
        <span className="entry-memory-line" />
      </div>
      <span className="entry-art-label">
        <Sparkles size={13} /> Vista ilustrativa
      </span>
    </div>
  );
}
