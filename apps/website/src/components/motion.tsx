"use client";

/**
 * Animations du site (Framer Motion, paquet `motion`) :
 * - entrée : les éléments glissent en place quand ils arrivent à l'écran ;
 * - survol : soulèvement et accents animés ;
 * - après survol : retour en ressort à l'état de repos.
 *
 * « Réduire les animations » (préférence système) : les entrées et effets de survol, brefs et
 * déclenchés une seule fois, restent joués ; seules les boucles infinies s'arrêtent.
 */
import { MotionConfig, motion, useReducedMotion, type Variants } from "motion/react";
import type { ReactNode } from "react";

const ease = [0.22, 1, 0.36, 1] as const;
const spring = { type: "spring", stiffness: 320, damping: 22 } as const;

export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="never">{children}</MotionConfig>;
}

const container = (stagger: number, delay: number): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: stagger, delayChildren: delay } },
});

const moveIn = (from: "up" | "left" | "scale"): Variants => ({
  hidden:
    from === "left"
      ? { opacity: 0, x: -16 }
      : from === "scale"
        ? { opacity: 0, y: 16, scale: 0.94 }
        : { opacity: 0, y: 24 },
  show: { opacity: 1, x: 0, y: 0, scale: 1, transition: { duration: 0.7, ease } },
});

const tags = { div: motion.div, ul: motion.ul, ol: motion.ol, header: motion.header } as const;
const itemTags = { div: motion.div, li: motion.li, a: motion.a, p: motion.p, span: motion.span } as const;

/** Conteneur dont les enfants `<Item>` entrent l'un après l'autre. */
export function Stagger({
  as = "div",
  className,
  children,
  stagger = 0.08,
  delay = 0,
  onLoad = false,
  hidden = false,
}: {
  as?: keyof typeof tags;
  className?: string;
  children: ReactNode;
  stagger?: number;
  delay?: number;
  /** Anime au chargement (haut de page) plutôt qu'à l'arrivée dans l'écran. */
  onLoad?: boolean;
  /** Décoratif : masqué aux lecteurs d'écran. */
  hidden?: boolean;
}) {
  const Tag = tags[as];
  return (
    <Tag
      className={className}
      aria-hidden={hidden || undefined}
      variants={container(stagger, delay)}
      initial="hidden"
      {...(onLoad ? { animate: "show" } : { whileInView: "show", viewport: { once: true, margin: "-80px" } })}
    >
      {children}
    </Tag>
  );
}

/** Élément d'un `<Stagger>` : entrée animée, soulèvement optionnel au survol. */
export function Item({
  as = "div",
  className,
  children,
  from = "up",
  lift = 0,
  href,
}: {
  as?: keyof typeof itemTags;
  className?: string;
  children: ReactNode;
  from?: "up" | "left" | "scale";
  /** Hauteur du soulèvement au survol, en pixels (0 : aucun). */
  lift?: number;
  href?: string;
}) {
  const Tag = itemTags[as] as typeof motion.div;
  const base = moveIn(from);
  return (
    <Tag
      className={className}
      {...(href ? { href } : {})}
      // Aucun libellé de variante ici (initial, whileHover…) : un enfant qui en porte un « pilote »
      // ses propres variantes et n'est plus animé par le <Stagger> parent (il resterait masqué).
      variants={base}
      whileHover={lift ? { y: -lift, transition: spring } : undefined}
      whileTap={lift ? { scale: 0.98 } : undefined}
    >
      {children}
    </Tag>
  );
}

/** Section ou titre qui glisse en place à son arrivée dans l'écran. */
export function Reveal({ className, children, delay = 0 }: { className?: string; children: ReactNode; delay?: number }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.8, ease, delay }}
    >
      {children}
    </motion.div>
  );
}

/** Ligne de titre qui monte depuis un masque. */
export function MaskLine({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <span className="block overflow-hidden pb-[0.08em]">
      <motion.span
        className={`block ${className ?? ""}`}
        initial={{ y: "110%" }}
        animate={{ y: 0 }}
        transition={{ duration: 0.9, ease, delay }}
      >
        {children}
      </motion.span>
    </span>
  );
}

/**
 * Barre d'accent qui se déploie au survol du parent (`group`) et se replie ensuite.
 * Transition Tailwind : s'inverse proprement à la sortie du survol.
 */
export function HoverBar({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`block h-px origin-left scale-x-0 bg-signal-400 transition-transform duration-500 ease-out group-hover:scale-x-100 ${className ?? ""}`}
    />
  );
}

/** Flèche qui glisse vers la droite au survol du parent (`group`) puis revient. */
export function HoverArrow({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block opacity-50 transition duration-300 ease-out group-hover:translate-x-1 group-hover:opacity-100 ${className ?? ""}`}
    >
      →
    </span>
  );
}

/** Bouton/lien avec léger grossissement au survol et retour en ressort. */
export function PressLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <motion.a
      href={href}
      className={className}
      initial="show"
      animate="show"
      whileHover="hover"
      whileTap={{ scale: 0.97 }}
      variants={{ show: { scale: 1 }, hover: { scale: 1.04 } }}
      transition={spring}
    >
      {children}
    </motion.a>
  );
}

/** Cadre de sélection de l'éditeur visuel : se redimensionne en boucle comme sous la souris. */
export function ResizingSelection({ className }: { className?: string }) {
  // Boucle infinie : arrêtée si l'utilisateur demande à réduire les animations.
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={`origin-left ${className ?? ""}`}
      animate={reduce ? undefined : { scaleX: [1, 0.82, 0.82, 1, 1], scaleY: [1, 1, 1.12, 1.12, 1] }}
      transition={{ duration: 6, ease: "easeInOut", repeat: Infinity, times: [0, 0.2, 0.45, 0.7, 1] }}
    />
  );
}

/** En-tête qui descend à l'ouverture de la page. */
export function SlideDownHeader({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <motion.header
      className={className}
      initial={{ y: -56, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.6, ease }}
    >
      {children}
    </motion.header>
  );
}
