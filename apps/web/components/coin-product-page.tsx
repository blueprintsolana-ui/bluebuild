"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowUpRight, Maximize2 } from "lucide-react";

import CopyButton from "./copy-button";
import ImageLightbox from "./image-lightbox";
import { Wordmark } from "./landing/wordmark";
import { CountUp, useSheetReveal } from "./pitch-deck-motion";
import type { CoinPageData, PitchPart } from "../lib/coin-page";
import { costRows, money, partsHeadline, shortSpec } from "../lib/pitch-deck";
import { resolveProductModel } from "../lib/product-model";

const ProductModelViewer = dynamic(() => import("./product-model-viewer"), {
  ssr: false,
  loading: () => <div className="pd-loading">Loading 3D model…</div>,
});

type Sheet = { id: string; label: string; title: string; content: ReactNode };

/** Parts shown before "Show more". */
const MAIN_PARTS = 8;

/** Sets the item's place in its sheet's staggered entrance. */
const order = (index: number) => ({ "--i": index }) as CSSProperties;

function firstSentence(text: string) {
  const match = text.match(/^.*?[.!?](\s|$)/);
  return (match ? match[0] : text).trim();
}

function BulletList({ items }: { items: string[] }) {
  return (
    <ul className="pd-bullets">
      {items.map((item, index) => <li key={item} className="pd-item" style={order(index)}>{item}</li>)}
    </ul>
  );
}

function PartsTable({ parts }: { parts: PitchPart[] }) {
  const [all, setAll] = useState(false);
  const dearest = Math.max(0, ...parts.map((part) => part.cost_usd || 0));
  // The first few parts are the dearest; a long tail of resistors would bury them.
  const main = parts.length > MAIN_PARTS + 2 ? parts.slice(0, MAIN_PARTS) : parts;
  const rest = parts.slice(main.length);
  const restCost = rest.reduce((sum, part) => sum + (part.cost_usd || 0), 0);
  return (
    <>
    <table className="pd-parts">
      <thead>
        <tr>
          <th scope="col">Part and why it&apos;s there</th>
          <th scope="col">Qty</th>
          <th scope="col">{dearest > 0 ? "Cost" : ""}</th>
        </tr>
      </thead>
      <tbody>
        {(all ? parts : main).map((part, index) => (
          <tr key={part.name} className="pd-item" style={order(Math.min(index, 10))}>
            <td>
              <b>{part.name}</b>
              {(part.why || part.category) && <span>{part.why || part.category}</span>}
              {part.cost_usd ? (
                <i className="pd-parts__bar" aria-hidden="true" style={{ width: `${Math.max(1, (part.cost_usd / dearest) * 100)}%` }} />
              ) : null}
            </td>
            <td>×{part.count}</td>
            <td>{part.cost_usd ? money(part.cost_usd) : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
    {rest.length > 0 && (
      <button type="button" className="pd-btn pd-parts__more" aria-expanded={all} onClick={() => setAll(!all)}>
        {all ? "Show main parts only" : `Show ${rest.length} smaller parts${restCost ? ` (${money(restCost)} together)` : ""}`}
      </button>
    )}
    </>
  );
}

export default function CoinProductPage({ launch, pitch }: CoinPageData) {
  const root = useRef<HTMLDivElement>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [view, setView] = useState(0);
  const [active, setActive] = useState("cover");
  useSheetReveal(root);

  const copy = pitch?.copy || null;
  const title = pitch?.title || launch.name;
  const description = pitch?.description || launch.description;
  const tagline = copy?.tagline || (description ? firstSentence(description) : "");
  const images = pitch?.images?.length ? pitch.images : [{ url: launch.image_url, label: launch.name }];
  const shown = images[Math.min(view, images.length - 1)];
  const model = useMemo(
    () => resolveProductModel(pitch?.product_model, pitch?.mechanical, Array.isArray(pitch?.components) ? pitch.components : []),
    [pitch],
  );
  const highlights = copy?.highlights?.length ? copy.highlights : pitch?.features || [];
  const materials = copy?.materials?.length ? copy.materials : pitch?.fabrication || [];
  const steps = copy?.how_it_works?.length
    ? copy.how_it_works
    : (pitch?.subsystems || []).map((system) => `${system.name}: ${system.purpose}`);
  const costs = costRows(copy?.production_estimates || [], copy?.tooling_cost_usd);
  const priciest = Math.max(1, ...costs.map((row) => row.total));
  const cheapest = costs.length ? costs[costs.length - 1] : null;
  const parts = pitch?.parts || [];
  const specs = pitch?.specs || [];
  const spec = (label: string) => specs.find((item) => item.label === label)?.value;
  const socials = [
    launch.twitter && { label: "X", href: launch.twitter },
    launch.telegram && { label: "Telegram", href: launch.telegram },
  ].filter(Boolean) as { label: string; href: string }[];

  const facts = [
    pitch?.estimated_cost_usd && { label: "Prototype parts", value: <CountUp value={pitch.estimated_cost_usd} format={money} />, note: "for one unit" },
    cheapest && { label: `Each at ${cheapest.volume}`, value: <CountUp value={cheapest.total} format={money} />, note: cheapest.tooling ? "estimate, with tooling" : "rough estimate" },
    spec("Parts") && { label: "Parts", value: <CountUp value={Number(spec("Parts"))} format={(value) => String(Math.round(value))} />, note: "inside" },
    spec("Size") && { label: "Size", value: spec("Size"), note: "outside" },
    spec("Build steps") && { label: "Build steps", value: <CountUp value={Number(spec("Build steps"))} format={(value) => String(Math.round(value))} />, note: spec("Difficulty") || "to assemble" },
  ].filter(Boolean).slice(0, 4) as { label: string; value: ReactNode; note: string }[];

  const sheets: Sheet[] = [];
  if (copy?.problem) {
    sheets.push({ id: "problem", label: "Problem", title: "The problem", content: <p className="pd-statement pd-item">{copy.problem}</p> });
  }
  if (description || highlights.length) {
    sheets.push({
      id: "product",
      label: "Product",
      title: "What it does",
      content: (
        <>
          {highlights.length > 0 && (
            <ul className="pd-checks">
              {highlights.map((item, index) => (
                <li key={item} className="pd-item" style={order(index)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13l5 5L20 6" pathLength="1" /></svg>
                  {item}
                </li>
              ))}
            </ul>
          )}
          {description && description !== copy?.pitch && (
            <details className="pd-more pd-item" style={order(highlights.length)} open={!highlights.length}>
              <summary>Full description</summary>
              <p>{description}</p>
            </details>
          )}
        </>
      ),
    });
  }
  if (steps.length) {
    sheets.push({
      id: "how-it-works",
      label: "How it works",
      title: `How it works, in ${steps.length} step${steps.length === 1 ? "" : "s"}`,
      content: (
        <ol className="pd-steps">
          {steps.map((step, index) => (
            <li key={step} style={order(index)}><span aria-hidden="true">{index + 1}</span><p>{step}</p></li>
          ))}
        </ol>
      ),
    });
  }
  if (model) {
    sheets.push({
      id: "model",
      label: "3D model",
      title: "Look inside",
      content: (
        <>
          <p className="pd-note">Drag to turn it around. Switch to Internal to see where the parts sit.</p>
          <ProductModelViewer model={model} />
        </>
      ),
    });
  }
  if (copy?.use_cases?.length || copy?.target_market || copy?.audience) {
    sheets.push({
      id: "use-cases",
      label: "Who it's for",
      title: "Who it's for",
      content: (
        <>
          {(copy.audience || copy.target_market) && (
            <dl className="pd-who">
              {copy.audience && <div className="pd-item"><dt>Users</dt><dd>{copy.audience}</dd></div>}
              {copy.target_market && <div className="pd-item" style={order(1)}><dt>Market</dt><dd>{copy.target_market}</dd></div>}
            </dl>
          )}
          {copy.use_cases && copy.use_cases.length > 0 && (
            <div className="pd-uses">
              {copy.use_cases.map((useCase, index) => (
                <div key={useCase.title} className="pd-item" style={order(index + 2)}>
                  <h3>{useCase.title}</h3>
                  <p>{useCase.detail}</p>
                </div>
              ))}
            </div>
          )}
        </>
      ),
    });
  }
  if (costs.length || pitch?.estimated_cost_usd) {
    sheets.push({
      id: "costs",
      label: "Cost to make",
      title: cheapest ? `About ${money(cheapest.total)} each at ${cheapest.volume}` : `About ${money(pitch!.estimated_cost_usd!)} in parts`,
      content: (
        <>
          {costs.length > 0 && (
            <figure className="pd-costs">
              <figcaption>
                <span><i className="is-unit" /> Making one unit</span>
                {costs.some((row) => row.tooling > 0) && <span><i className="is-tooling" /> Share of one-time tooling</span>}
              </figcaption>
              {costs.map((row) => (
                <div key={row.volume} className="pd-cost">
                  <div className="pd-cost__head"><span>{row.volume}</span><b><CountUp value={row.total} format={money} /> each</b></div>
                  <div className="pd-cost__track" aria-hidden="true">
                    <i className="is-unit" style={{ width: `${(row.unit / priciest) * 100}%` }} />
                    {row.tooling > 0 && <i className="is-tooling" style={{ width: `${(row.tooling / priciest) * 100}%` }} />}
                  </div>
                  <p>
                    {row.tooling > 0 && `${money(row.unit)} to make, plus ${money(row.tooling)} of tooling. `}
                    {row.notes}
                  </p>
                </div>
              ))}
            </figure>
          )}
          <dl className="pd-figures">
            {pitch?.estimated_cost_usd ? <div className="pd-item"><dt>One prototype</dt><dd>{money(pitch.estimated_cost_usd)}</dd><span>parts only, bought one at a time</span></div> : null}
            {copy?.tooling_cost_usd ? <div className="pd-item" style={order(1)}><dt>One-time tooling</dt><dd>{money(copy.tooling_cost_usd)}</dd><span>moulds and fixtures, paid once</span></div> : null}
          </dl>
          {copy?.manufacturing_notes?.length ? <BulletList items={copy.manufacturing_notes} /> : null}
          <p className="pd-note">Rough engineering estimates from the design, not supplier quotes.</p>
        </>
      ),
    });
  }
  if (parts.length) {
    sheets.push({ id: "parts", label: "Parts", title: partsHeadline(parts), content: <PartsTable parts={parts} /> });
  }
  if (specs.length || materials.length) {
    sheets.push({
      id: "specs",
      label: "Specs",
      title: "Specs and materials",
      content: (
        <div className="pd-specs">
          {specs.length > 0 && (
            <dl>
              {specs.map((item, index) => (
                <div key={item.label} className="pd-item" style={order(index)}><dt>{item.label}</dt><dd>{shortSpec(item.value)}</dd></div>
              ))}
            </dl>
          )}
          {materials.length > 0 && <div><h3>Made from</h3><BulletList items={materials} /></div>}
        </div>
      ),
    });
  }
  if (pitch?.build_steps?.length) {
    sheets.push({
      id: "build",
      label: "Build plan",
      title: `Built in ${pitch.build_steps.length} steps`,
      content: (
        <ol className="pd-build">
          {pitch.build_steps.map((step, index) => <li key={`${index}-${step}`} className="pd-item" style={order(Math.min(index, 10))}>{step}</li>)}
        </ol>
      ),
    });
  }

  const sheetKey = sheets.map((sheet) => sheet.id).join(" ");
  useEffect(() => {
    if (!("IntersectionObserver" in window)) return undefined;
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((entry) => entry.isIntersecting && setActive(entry.target.id)),
      { rootMargin: "-35% 0px -60% 0px" },
    );
    ["cover", ...sheetKey.split(" ")].forEach((id) => {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    });
    return () => observer.disconnect();
  }, [sheetKey]);

  const index = [{ id: "cover", label: "Overview" }, ...sheets];
  const position = Math.max(0, index.findIndex((item) => item.id === active));

  return (
    <div className="pd-root" ref={root}>
      <header className="pd-bar">
        <Link href="/" aria-label="Bluebuild home"><Wordmark height={24} /></Link>
        <span className="pd-bar__where" aria-hidden="true">{position + 1}/{index.length} · {index[position].label}</span>
        <a href={launch.pump_url} target="_blank" rel="noreferrer" className="pd-btn is-amber">Buy ${launch.symbol}</a>
        <i className="pd-bar__progress" aria-hidden="true" style={{ transform: `scaleX(${(position + 1) / index.length})` }} />
      </header>

      <div className="pd-layout">
        <nav className="pd-index" aria-label="Pitch deck contents">
          {index.map((item, itemIndex) => (
            <a key={item.id} href={`#${item.id}`} aria-current={item.id === active ? "true" : undefined}>
              <span>{String(itemIndex + 1).padStart(2, "0")}</span>{item.label}
            </a>
          ))}
        </nav>

        <main className="pd-main">
          <section id="cover" className="pd-cover">
            <div className="pd-cover__text">
              <div className="pd-coin">
                {/* eslint-disable-next-line @next/next/no-img-element -- coin logo from public storage */}
                <img src={launch.image_url} alt="" />
                <span><b>{launch.name}</b>${launch.symbol} · Pitch deck</span>
              </div>
              <h1>{title.replace(/(\S)-(?=\S)/g, "$1\u2011")}</h1>
              {tagline && <p className="pd-cover__tagline">{tagline}</p>}
              {copy?.pitch && <p className="pd-cover__pitch">{copy.pitch}</p>}
              <div className="pd-actions">
                <a href={launch.pump_url} target="_blank" rel="noreferrer" className="pd-btn is-amber is-big">
                  View on pump.fun <ArrowUpRight size={17} aria-hidden="true" />
                </a>
                {socials.map((social) => (
                  <a key={social.href} href={social.href} target="_blank" rel="noreferrer nofollow" className="pd-btn is-big">{social.label}</a>
                ))}
              </div>
              <div className="pd-contract">
                <span>Contract</span>
                <code title={launch.mint}>{launch.mint.slice(0, 6)}…{launch.mint.slice(-6)}</code>
                <CopyButton value={launch.mint} label="Copy contract address" />
              </div>
            </div>

            <div className="pd-views">
              <span className="craft-tape pd-views__tape" aria-hidden="true" />
              <button type="button" className="pd-views__main" onClick={() => setLightboxIndex(Math.min(view, images.length - 1))} aria-label={`Open ${shown.label} full size`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- product render from public storage */}
                <img key={shown.url} src={shown.url} alt={shown.label} />
                <span><Maximize2 size={13} aria-hidden="true" /> {shown.label}</span>
              </button>
              {images.length > 1 && (
                <div className="pd-views__tabs">
                  {images.map((image, imageIndex) => (
                    <button key={image.url} type="button" aria-pressed={imageIndex === view} onClick={() => setView(imageIndex)}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- product render from public storage */}
                      <img src={image.url} alt="" />
                      {image.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {facts.length > 0 && (
              <dl className="pd-facts" style={{ "--facts": facts.length } as CSSProperties}>
                {facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd><span>{fact.note}</span></div>)}
              </dl>
            )}
          </section>

          {sheets.map((sheet, sheetIndex) => (
            <section key={sheet.id} id={sheet.id} className="pd-sheet" data-sheet aria-labelledby={`${sheet.id}-title`}>
              <div className="pd-sheet__label"><span>{String(sheetIndex + 2).padStart(2, "0")}</span>{sheet.label}</div>
              <h2 id={`${sheet.id}-title`}>{sheet.title}</h2>
              {sheet.content}
            </section>
          ))}

          <section className="pd-end">
            <div>
              <h2>Have your own product idea?</h2>
              <p>Describe it in one sentence and Bluebuild draws the parts, wiring, 3D model and build steps.</p>
            </div>
            <Link href="/app" className="pd-btn is-big">Design yours on Bluebuild</Link>
          </section>

          <footer className="pd-foot">
            <p>
              This pitch deck was generated by Bluebuild from the design when its community coin launched. The coin was created by the
              designer from their own wallet on pump.fun. Bluebuild doesn&apos;t endorse or promote it, takes no fee, and has no control
              over it. Cost figures are rough estimates. Crypto assets are risky and can lose all their value.
            </p>
            <p>Bluebuild is an independent open-source project. Not affiliated with Blueprint.io.</p>
          </footer>
        </main>
      </div>

      {lightboxIndex !== null && (
        <ImageLightbox
          images={images.map((image) => ({ src: image.url, label: image.label }))}
          index={lightboxIndex}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  );
}
