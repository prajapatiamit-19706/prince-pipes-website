"use client";

import React, { useState, useEffect } from "react";
import { HeroBadge } from "./HeroBadge";
import { HeroButtons } from "./HeroButtons";
import { HeroStats } from "./HeroStats";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";

const HEADLINES = [
  "Engineering Excellence in Every Pipe",
  "Precision Crafted for Industrial Performance",
  "Reliability Built into Every Connection",
  "Innovative Solutions for Extreme Conditions"
];

const HIGHLIGHT_WORDS = ["Excellence", "Performance", "Reliability", "Innovative"];

export function HeroContent({ data }) {
  const [currentIndex, setCurrentIndex] = useState(0);

  // Initial mount animations
  useGSAP(() => {
    let mm = gsap.matchMedia();

    // Desktop entrance
    mm.add("(min-width: 769px)", () => {
      const tl = gsap.timeline({ defaults: { ease: "power2.out" }, delay: 0.1 });

      tl.fromTo(".hero-badge-anim", { opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: 0.6 })
        .fromTo(
          ".hero-headline-char",
          { opacity: 0, x: -6 },
          { opacity: 1, x: 0, duration: 0.22, stagger: 0.022, ease: "power2.out" },
          "-=0.3"
        )
        .fromTo(".hero-desc-anim", { opacity: 0, x: -16 }, { opacity: 1, x: 0, duration: 0.6 }, "-=0.2")
        .fromTo(".hero-btn-anim", { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.6 }, "-=0.35");
    });

    // Mobile entrance (snappy, lightweight, no frame-drops)
    mm.add("(max-width: 768px)", () => {
      const tl = gsap.timeline({ defaults: { ease: "power2.out" }, delay: 0.05 });

      tl.fromTo(".hero-badge-anim", { opacity: 0, y: -8 }, { opacity: 1, y: 0, duration: 0.45 })
        .fromTo(
          ".hero-headline-char",
          { opacity: 0, x: -4 },
          { opacity: 1, x: 0, duration: 0.18, stagger: 0.015, ease: "power2.out" },
          "-=0.2"
        )
        .fromTo(".hero-desc-anim", { opacity: 0, x: -10 }, { opacity: 1, x: 0, duration: 0.45 }, "-=0.15")
        .fromTo(".hero-btn-anim", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.45 }, "-=0.25");
    });
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      // 1. Backspace current characters (right to left) smoothly
      gsap.to(".hero-headline-char", {
        opacity: 0,
        x: -4,
        duration: 0.08,
        stagger: {
          each: 0.015,
          from: "end"
        },
        ease: "power1.in",
        onComplete: () => {
          // 2. Change text
          setCurrentIndex((prev) => (prev + 1) % HEADLINES.length);

          // 3. Type new characters in (left to right) smoothly
          setTimeout(() => {
            gsap.fromTo(".hero-headline-char",
              { opacity: 0, x: 6 },
              { opacity: 1, x: 0, duration: 0.22, stagger: 0.022, ease: "power2.out" }
            );
          }, 40);
        }
      });
    }, 10000); // 10 seconds

    return () => clearInterval(interval);
  }, []);

  if (!data) return null;

  const currentWords = HEADLINES[currentIndex].split(" ");

  return (
    <div className="w-full flex flex-col justify-start lg:justify-start h-full relative z-10 pt-4 pb-8 lg:pt-10 lg:pb-0">
      <div className="hero-badge-anim opacity-0">
        <HeroBadge text={data.trustBadge} />
      </div>

      <h1 className="text-5xl md:text-6xl lg:text-[4rem] font-bold text-text leading-[1.1] tracking-tight mb-6 max-w-2xl flex flex-wrap gap-x-4 min-h-[140px] md:min-h-[160px] lg:min-h-[190px] transform-gpu">
        {currentWords.map((word, i) => (
          <div key={`${currentIndex}-${i}`} className="flex overflow-hidden pb-2">
            {word.split("").map((char, j) => (
              <span
                key={j}
                className={`hero-headline-char inline-block opacity-0 ${HIGHLIGHT_WORDS.includes(word) ? 'text-[#c29b62]' : 'text-primary'}`}
              >
                {char === ' ' ? '\u00A0' : char}
              </span>
            ))}
          </div>
        ))}
      </h1>

      <p className="hero-desc-anim opacity-0 text-lg text-text-secondary max-w-xl leading-relaxed">
        {data.description}
      </p>

      <div className="hero-btn-anim opacity-0 mt-6">
        <HeroButtons buttons={data.buttons} />
      </div>

      <div className="hero-stat-anim mt-12">
        <HeroStats statistics={data.statistics} />
      </div>
    </div>
  );
}
