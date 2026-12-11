"use client";

import Image from "next/image";
import Link from "next/link";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { Icon } from "./landing-icon";
import styles from "./landing.module.css";

const assets = "/overcomers";
const facebookPage = "https://www.facebook.com/theovercomerchurch";
const facebookFeedHeight = 660;
const currentYear = 2026;
const links = [
  ["Home", "#home"],
  ["About Us", "#about"],
  ["Ministries", "#ministries"],
  ["Leadership", "#leadership"],
  ["Get Connected", "#connect"],
  ["Give", "#give"],
];

const pillars = [
  {
    icon: "graphic_eq",
    title: "Passionate Worship",
    text: "We express authentic praise unreservedly. Encounter an atmosphere where the Holy Spirit moves freely, restoring broken hearts and filling lives with supernatural joy.",
  },
  {
    icon: "auto_stories",
    title: "Biblical Truth & Growth",
    text: "Grounded deeply in Acts 2:38 and apostolic doctrine. We preach practical, transformative scriptures that equip everyday disciples to flourish and conquer life’s storms.",
  },
  {
    icon: "volunteer_activism",
    title: "Loving Community",
    text: "Faith was never meant to be walked alone. Connect through life groups, family meals, youth events, and community service projects that foster lifelong Christian friendships.",
  },
] as const;

const leaderGroups = [
  {
    title: "Departmental Leaders",
    badge: "Departmental",
    icon: "groups",
    text: "Guiding core demographic and fellowship ministries",
    leaders: [
      { title: "Men’s Ministry President", photo: "mens-leader.jpg", text: "Equipping men of purpose to lead godly homes and lives." },
      { title: "Ladies Ministry President", photo: "ladies-leader.jpg", text: "Nurturing women in prayer, devotion, and sisterhood." },
      { title: "Children’s Ministry President", photo: "soc-leader.jpg", text: "Helps children know Jesus through Bible lessons, prayer, and play." },
      { title: "Youth President", photo: "youth-president.jpg", text: "Igniting passion for Christ among middle and high school students." },
    ],
  },
  {
    title: "Ministerial Leaders",
    badge: "Ministerial",
    icon: "church",
    text: "Overseeing essential worship, administration, and service operations",
    leaders: [
      { title: "Music Director", photo: "music-director.jpg", text: "Directing worship encounters and musical excellence in the sanctuary." },
      { title: "Communication President", photo: "communication-president.jpg", text: "Managing media, digital outreach, and church-wide communications." },
      { title: "Ushering Leader", photo: "ushering-leader.jpg", text: "Welcoming congregants and maintaining sanctuary hospitality and order." },
      { title: "Finance President", photo: "finance-president.jpg", text: "Ensuring transparent stewardship, accounting, and resource allocation." },
    ],
  },
] as const;

const ministries = [
  { title: "Overcomers Kids", label: "Ages 0–13", photo: "children-ministry.jpg", text: "Children discover God’s love through Bible stories, worship songs, and hands-on activities guided by teachers who care for them." },
  { title: "NextGen Youth", label: "Youth ministry", photo: "youth-department.jpg", text: "A place for young people to ask honest questions, build friendships, and grow in their faith through worship, fellowship, and serving together." },
  { title: "Men of Purpose", label: "Men’s Ministry", photo: "mens-department.jpg", text: "Iron sharpening iron. Equipping men to be godly leaders in their homes, businesses, and communities through monthly breakfasts and study huddles." },
  { title: "Women of Grace", label: "Women’s Ministry", photo: "ladies-department.jpg", text: "Cultivating spiritual depth, intercessory prayer, and sisterhood. Join our seasonal Bible studies, quarterly brunches, and annual retreat." },
  { title: "Worship & Creative Arts", label: "Music Ministry", photo: "music-ministry.jpg", text: "Leading the church into the presence of God through vocal excellence, dynamic instrumentation, audio engineering, lighting, and digital media." },
  { title: "City Hope & Missions", label: "City Outreach", photo: "outreach.jpg", text: "We share the love of Jesus by serving our neighbors, caring for people in need, and supporting missionaries who share the gospel." },
];

const nextSteps = [
  { title: "First Time Guest", text: "Let us know you're coming. We will have a dedicated parking spot and volunteer waiting with a gift pack." },
  { title: "Book a Bible Study", text: "Explore God’s Word with someone from our church, ask your questions, and learn what it means to follow Jesus." },
  { title: "Decide to Follow Jesus", text: "Reflect on what you’ve learned, pray, and decide whether you’re ready to turn to Jesus and follow Him." },
  { title: "Water Baptism & Fellowship", text: "Be baptized in the name of Jesus Christ, as taught in Acts 2:38, and keep growing in faith alongside your church family." },
];

const givingAmounts = [50, 100, 500, 1000];
const pesos = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  maximumFractionDigits: 0,
});

function SectionHeading({ label, title, text }: { label: string; title: string; text: string }) {
  return (
    <div className={styles.sectionHeading}>
      <p className={styles.eyebrow}>{label}</p>
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}

// Show the church’s Facebook timeline with a direct link visitors can also open.
function FacebookUpdates() {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const container = frame.current;
    if (!container) return;

    // Facebook uses the requested width when it loads, so keep it in sync with the frame.
    const observer = new ResizeObserver(() => setWidth(container.clientWidth));
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const feedUrl = `https://www.facebook.com/plugins/page.php?${new URLSearchParams({
    href: facebookPage,
    tabs: "timeline",
    width: String(width),
    height: String(facebookFeedHeight),
    show_facepile: "false",
  })}`;

  return (
    <section className={styles.facebookUpdates} aria-labelledby="facebook-updates-title" data-spotlight>
      <div className={styles.facebookCopy}>
        <h3 id="facebook-updates-title">Stay connected with Overcomers</h3>
        <p>Follow our Facebook page for church updates and a look at life at Overcomers.</p>
        <a className={styles.facebookLink} href={facebookPage} target="_blank" rel="noopener noreferrer" data-spotlight>
          Open on Facebook <Icon name="north_east" />
        </a>
      </div>
      <div className={styles.facebookFrame} ref={frame} data-spotlight>
        <iframe
          title="UPCI Overcomers Church Facebook timeline"
          src={width >= 180 ? feedUrl : undefined}
          height={facebookFeedHeight}
          loading="lazy"
          allow="encrypted-media; picture-in-picture; web-share"
          allowFullScreen
        />
      </div>
    </section>
  );
}

// Build the public landing page and replace default church details with published values when available.
export default function Home() {
  const [content, setContent] = useState<Record<string, string>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [amount, setAmount] = useState(1000);
  const menuButton = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);
  const activeSpotlight = useRef<HTMLElement | null>(null);
  const sanctuaryReel = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = sanctuaryReel.current;
    if (!video) return;

    // Retry once on entry for browsers that defer autoplay below the fold.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      if (video.paused && !video.ended) void video.play().catch(() => {});
    });
    observer.observe(video);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (menuOpen) navigation.current?.querySelector("a")?.focus();
  }, [menuOpen]);

  function clearSpotlight() {
    const surface = activeSpotlight.current;
    if (!surface) return;

    surface.removeAttribute("data-spotlight-active");
    surface.style.removeProperty("--spotlight-x");
    surface.style.removeProperty("--spotlight-y");
    activeSpotlight.current = null;
  }

  // Move the glow only on the element the pointer is over. Touch scrolling stays separate.
  function moveSpotlight(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch" || !(event.target instanceof Element)) return;

    const surface = event.target.closest<HTMLElement>("[data-spotlight]");
    if (surface !== activeSpotlight.current) clearSpotlight();
    if (!surface) return;

    const bounds = surface.getBoundingClientRect();
    surface.style.setProperty("--spotlight-x", `${event.clientX - bounds.left}px`);
    surface.style.setProperty("--spotlight-y", `${event.clientY - bounds.top}px`);
    if (!activeSpotlight.current) {
      surface.setAttribute("data-spotlight-active", "");
      activeSpotlight.current = surface;
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/chms/public", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const rows: { key: string; value: string }[] = await response.json();
        setContent(Object.fromEntries(rows.map(({ key, value }) => [key, value])));
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const name = content.site_name || "UPCI Overcomers Church";
  const location = content.location || "Mother Ignacia, Diliman, Quezon City, Philippines, 1101";
  const schedule = content.service_info || "8:30 AM & 6:00 PM";
  const directions = `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", destination: location })}`;
  const contact = `mailto:${content.contact_email || "upciovercomerschurch@gmail.com"}`;
  const heroTitle = content.hero_title || "A place to belong. A faith to grow.";

  return (
    <div className={styles.site} id="home" onPointerMove={moveSpotlight} onPointerLeave={clearSpotlight}>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <header className="liquid-header" onKeyDown={(event) => {
        if (event.key !== "Escape" || !menuOpen) return;
        event.preventDefault();
        setMenuOpen(false);
        menuButton.current?.focus();
      }}>
        <div className={styles.headerInner}>
          <a className={styles.brand} data-spotlight href="#home" onClick={() => setMenuOpen(false)}>
            <span className={styles.brandImage} data-spotlight="media">
              <Image src={`${assets}/logo.jpg`} alt="" width={32} height={32} />
            </span>
            <span>{name}</span>
          </a>
          <nav id="church-navigation" ref={navigation} className={menuOpen ? styles.navOpen : styles.nav} data-spotlight aria-label="Main navigation">
            {links.map(([label, href]) => (
              <a key={href} href={href} data-spotlight onClick={() => setMenuOpen(false)}>{label}</a>
            ))}
          </nav>
          <div className={styles.headerActions}>
            <Link className={styles.portalLink} data-spotlight href="/portal">
              <span className={styles.portalLabel}>Member Portal</span>
              <span className={styles.profile} data-spotlight><Icon name="person" /></span>
            </Link>
            <button ref={menuButton} className={styles.menuButton} data-spotlight type="button" aria-label={menuOpen ? "Close navigation" : "Open navigation"} aria-expanded={menuOpen} aria-controls="church-navigation" onClick={() => setMenuOpen(!menuOpen)}>
              <Icon name={menuOpen ? "close" : "menu"} />
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        <section className={styles.hero} data-spotlight="dark">
          <div className={styles.heroImage}>
            <Image src={`${assets}/landing-background.jpg`} alt="" fill sizes="100vw" preload />
          </div>
          <div className={`${styles.container} ${styles.heroInner}`}>
            <div>
              <p className={`${styles.eyebrow} ${styles.welcomeBadge}`}><Icon name="church" /> An Apostolic Church</p>
              <h1>{heroTitle === "A place to belong. A faith to grow." ? <>A place to <em>belong.</em><br />A faith to grow.</> : heroTitle}</h1>
              <p className={styles.heroCopy}>{content.hero_subtitle || "Join us at Overcomers Church to worship Jesus, hear the Word of God, and grow in faith together."}</p>
              <div className={styles.heroActions}>
                <a className={styles.primaryAction} data-spotlight href={facebookPage} target="_blank" rel="noopener noreferrer">
                  Plan a Visit <Icon name="north_east" />
                </a>
                <a className={styles.watchAction} data-spotlight="dark" href="https://www.youtube.com/@theovercomerchurch" target="_blank" rel="noopener noreferrer">
                  <Icon name="play_circle" /> Watch Live
                </a>
              </div>
            </div>
            <section className={styles.worshipCard} id="sunday-worship" aria-labelledby="sunday-worship-heading" tabIndex={-1}>
              <h2 id="sunday-worship-heading"><Icon name="church" /> Sunday Worship</h2>
              <p className={styles.worshipTimes}><Icon name="schedule" /> <span>{schedule}</span></p>
              <p><Icon name="pin_drop" /> <span>{location}</span></p>
              <a className={styles.directionsLink} href={directions} target="_blank" rel="noopener noreferrer">
                Get Directions <Icon name="north_east" />
              </a>
            </section>
          </div>
        </section>

        <section className={`${styles.container} ${styles.welcomeSection}`} id="about">
          <div className={styles.welcomeGrid}>
            <div className={styles.welcomeCopy}>
              <p className={styles.eyebrow}>You Are Welcome Here</p>
              <h2>Rooted in the Apostles’ Doctrine, Overflowing with Grace.</h2>
              <p>At UPCI Overcomers Church, we are united by a deep hunger for God’s presence and genuine fellowship with one another. Whether you are stepping through church doors for the first time in years or searching for a devoted family in Christ, there is a seat at the table with your name on it.</p>
              <div className={styles.years}>
                <strong>5+</strong>
                <p>Years of Faithful Ministry</p>
              </div>
              <details className={styles.reelDescription}>
                <summary>Read the sanctuary reel description</summary>
                <p id="sanctuary-reel-description">The reel opens with an empty sanctuary and the words “This is not the church.” It then shows people praying, waving, and worshipping together with the words “This is.” It ends with a gathering in the sanctuary and the message “You are welcome here.” Instrumental music plays throughout.</p>
              </details>
            </div>
            <div className={styles.reelColumn} id="watch">
              <div className={styles.reel} data-spotlight="media">
                <video ref={sanctuaryReel} aria-label="UPCI Overcomers Church sanctuary reel" aria-describedby="sanctuary-reel-description" autoPlay muted playsInline controls poster={`${assets}/church-reel-poster.webp`}>
                  <source src={`${assets}/church-video.mp4`} type="video/mp4" />
                  <track kind="captions" src={`${assets}/church-reel-en.vtt`} srcLang="en" label="English" />
                  Your browser does not support embedded video.
                </video>
                <span className={styles.reelLabel}>Sanctuary reel</span>
              </div>
              <blockquote className={styles.scripture}>
                <p>“And they overcame him by the blood of the Lamb...”</p>
                <cite>— Revelation 12:11</cite>
              </blockquote>
            </div>
          </div>
          <div className={styles.pillars}>
            {pillars.map(({ icon, title, text }) => (
              <article className={styles.pillar} data-spotlight key={title}>
                <div className={styles.pillarIcon}><Icon name={icon} /></div>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={`${styles.container} ${styles.tallSection}`} id="leadership">
          <SectionHeading label="Servant Leadership" title="Our Leadership" text="Guided by faith, devoted to truth, and called to serve God's people with humility and compassion." />
          <article className={styles.pastor} data-spotlight>
            <div className={styles.portrait} data-spotlight="media">
              <Image src={`${assets}/pastor.jpeg`} alt="Lead Pastor" fill sizes="(max-width: 767px) 208px, 256px" />
            </div>
            <p className={styles.badge}>Lead Pastor</p>
            <h3>Pastor</h3>
            <p>Faithfully shepherding the flock, preaching the apostolic truth of Acts 2:38, and casting spiritual vision for UPCI Overcomers Church.</p>
          </article>
          {leaderGroups.map(({ title, badge, icon, text, leaders }) => (
            <div className={styles.leaderGroup} key={title}>
              <div className={styles.groupHeading}>
                <span className={styles.groupIcon}><Icon name={icon} /></span>
                <div><h3>{title}</h3><p>{text}</p></div>
              </div>
              <div className={styles.fourColumns}>
                {leaders.map((leader) => (
                  <article className={styles.leader} data-spotlight key={leader.title}>
                    <div className={styles.portrait} data-spotlight="media">
                      <Image src={`${assets}/${leader.photo}`} alt={leader.title} fill sizes="(min-width: 1280px) 252px, (min-width: 1024px) 20vw, 304px" />
                    </div>
                    <p className={styles.badge}>{badge}</p>
                    <h4>{leader.title}</h4>
                    <p>{leader.text}</p>
                  </article>
                ))}
              </div>
            </div>
          ))}
        </section>

        <section className={`${styles.container} ${styles.section}`} id="ministries">
          <SectionHeading label="Connect & Serve" title="Ministries for Every Season of Life" text="Find your passion, discover your calling, and form deep friendships within specialized ministries built to nourish your spiritual journey." />
          <div className={styles.ministryGrid}>
            {ministries.map(({ title, label, photo, text }) => (
              <article className={styles.ministry} data-spotlight key={title}>
                <div className={styles.ministryPhoto} data-spotlight="media">
                  <Image src={`${assets}/${photo}`} alt="" fill sizes="(max-width: 767px) 100vw, (max-width: 1023px) 50vw, 33vw" />
                  <span className={styles.badge}>{label}</span>
                </div>
                <div className={styles.ministryCopy}>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className={`${styles.container} ${styles.tallSection}`} id="connect">
          <SectionHeading label="Next Steps" title="Where Are You on the Journey?" text="Every spiritual journey begins with a single intentional step. Here is how you can jump in and grow right now." />
          <ol className={`${styles.fourColumns} ${styles.steps}`}>
            {nextSteps.map(({ title, text }, index) => (
              <li className={styles.step} data-spotlight key={title}>
                <span className={styles.stepNumber} aria-hidden="true">{index + 1}</span>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
          <FacebookUpdates />
        </section>

        <section className={`${styles.container} ${styles.givingSection}`} id="give">
          <div className={styles.giving} data-spotlight="dark">
            <div className={styles.givingCopy}>
              <p className={styles.eyebrow}>Generosity &amp; Stewardship</p>
              <h2>Partner in the Mission of God.</h2>
              <p>Your faithful tithes and sacrificial offerings fund neighborhood relief, youth discipleship, gospel media, and church planting. Every seed you sow creates eternal harvest.</p>
            </div>
            <div className={styles.quickGive} data-spotlight>
              <div className={styles.quickGiveHeading}>
                <h3>Quick Give</h3>
                <span className={styles.badge}>General Tithes &amp; Offering</span>
              </div>
              <div className={`liquid-segments ${styles.presets}`} data-spotlight role="group" aria-label="Giving amount">
                {givingAmounts.map((value) => (
                  <button key={value} type="button" data-spotlight aria-pressed={amount === value} onClick={() => setAmount(value)}>{pesos.format(value)}</button>
                ))}
              </div>
              <a className={styles.giveAction} data-spotlight="dark" href={facebookPage} target="_blank" rel="noopener noreferrer">
                <Icon name="favorite" /> Ask about giving {pesos.format(amount)}
              </a>
              <p className={styles.gcash}>Message the church on Facebook for GCash details.</p>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={styles.container}>
          <div className={styles.footerGrid}>
            <div className={styles.footerBrand}>
              <a className={styles.brand} data-spotlight href="#home">
                <span className={styles.brandImage} data-spotlight="media">
                  <Image src={`${assets}/logo.jpg`} alt="" width={32} height={32} />
                </span>
                {name}
              </a>
              <p>A place to belong. A faith to grow.</p>
              <p>A warm, Christ-centered, apostolic community dedicated to worship, discipleship, and spiritual fellowship.</p>
            </div>
            <div>
              <h2 className={styles.eyebrow}>Service Times &amp; Location</h2>
              <div className={styles.footerDetail}><Icon name="schedule" /><p><strong>Sunday Worship</strong><br />{schedule}</p></div>
              <div className={styles.footerDetail}><Icon name="location_on" /><p><strong>Church Location</strong><br />{location}</p></div>
            </div>
            <div>
              <h2 className={styles.eyebrow}>Quick Links</h2>
              <ul>
                {links.slice(1).map(([label, href]) => <li key={href}><a href={href}>{label}</a></li>)}
                <li><a href={contact}>Contact Us</a></li>
              </ul>
            </div>
            <div>
              <h2 className={styles.eyebrow}>Fellowship &amp; Media</h2>
              <p>Connect with our digital campus and listen to uplifting apostolic teaching anytime.</p>
              <a className={styles.mediaLink} data-spotlight href="#watch"><Icon name="play_circle" /> Watch the sanctuary reel</a>
            </div>
          </div>
          <div className={styles.footerBottom}>
            <p>© {currentYear} {name}. All rights reserved.</p>
            <Link href="/portal"><Icon name="lock" /> Member Portal Access</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
