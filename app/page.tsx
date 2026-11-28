"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "./landing-icon";
import styles from "./landing.module.css";

const assets = "/overcomers";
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
  { title: "First Time Guest", action: "Plan a Visit", subject: "Plan a visit", text: "Let us know you're coming. We will have a dedicated parking spot and volunteer waiting with a gift pack." },
  { title: "Book a Bible Study", action: "Baptism Info", subject: "Bible study and baptism", text: "Explore God’s Word with someone from our church, ask your questions, and learn what it means to follow Jesus." },
  { title: "Decide to Follow Jesus", action: "Find a Group", subject: "Find a group", text: "Reflect on what you’ve learned, pray, and decide whether you’re ready to turn to Jesus and follow Him." },
  { title: "Water Baptism & Fellowship", action: "Join a Team", subject: "Join a team", text: "Be baptized in the name of Jesus Christ, as taught in Acts 2:38, and keep growing in faith alongside your church family." },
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

export default function Home() {
  const [content, setContent] = useState<Record<string, string>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [amount, setAmount] = useState(1000);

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
  const contact = `mailto:${content.contact_email || "upciovercomerschurch@gmail.com"}`;
  const heroTitle = content.hero_title || "A place to belong. A faith to grow.";

  return (
    <div className={styles.site} id="home">
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <a className={styles.brand} href="#home" onClick={() => setMenuOpen(false)}>
            <Image src={`${assets}/logo.jpg`} alt="" width={32} height={32} />
            <span>{name}</span>
          </a>
          <nav id="church-navigation" className={menuOpen ? styles.navOpen : styles.nav} aria-label="Main navigation">
            {links.map(([label, href]) => (
              <a key={href} href={href} onClick={() => setMenuOpen(false)}>{label}</a>
            ))}
          </nav>
          <div className={styles.headerActions}>
            <Link className={styles.portalLink} href="/portal">
              <span className={styles.portalLabel}>Member Portal</span>
              <span className={styles.profile}><Icon name="person" /></span>
            </Link>
            <button className={styles.menuButton} type="button" aria-label={menuOpen ? "Close navigation" : "Open navigation"} aria-expanded={menuOpen} aria-controls="church-navigation" onClick={() => setMenuOpen(!menuOpen)}>
              <Icon name={menuOpen ? "close" : "menu"} />
            </button>
          </div>
        </div>
      </header>

      <main>
        <section className={`${styles.container} ${styles.heroSection}`}>
          <div className={styles.hero}>
            <div className={styles.heroImage}>
              <Image src={`${assets}/hero-background.webp`} alt="" fill sizes="(max-width: 1280px) 100vw, 1216px" preload />
            </div>
            <div className={styles.rings} aria-hidden="true"><div><div /></div></div>
            <svg className={styles.star} aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 0L14.59 9.41L24 12L14.59 14.59L12 24L9.41 14.59L0 12L9.41 9.41L12 0Z" />
            </svg>
            <div className={styles.heroInner}>
              <div>
                <p className={`${styles.eyebrow} ${styles.welcomeBadge}`}>Welcome to {name}</p>
                <h1>{heroTitle === "A place to belong. A faith to grow." ? <>A place to <em>belong.</em><br />A faith to grow.</> : heroTitle}</h1>
                <p className={styles.heroCopy}>{content.hero_subtitle || "Worship with us and stay connected with the Overcomers church community. Experience passionate apostolic worship, life-giving biblical truth, and an authentic spiritual family ready to walk with you."}</p>
                <div className={styles.heroActions}>
                  <Link className={styles.primaryAction} href="/portal">Open Member Portal <Icon name="north_east" /></Link>
                  <a className={styles.watchAction} href="#watch"><Icon name="play_circle" /> Watch Live</a>
                </div>
              </div>
              <div className={styles.serviceStrip}>
                <div><span className={styles.serviceIcon}><Icon name="schedule" /></span><div><p className={styles.eyebrow}>Sunday Worship</p><p>{schedule}</p></div></div>
                <div><span className={styles.serviceIcon}><Icon name="pin_drop" /></span><div><p className={styles.eyebrow}>Church Sanctuary</p><p>{location}</p></div></div>
              </div>
            </div>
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
            </div>
            <div className={styles.reelColumn} id="watch">
              <div className={styles.reel}>
                <video aria-label="UPCI Overcomers Church sanctuary reel" autoPlay loop muted playsInline controls preload="metadata">
                  <source src={`${assets}/church-video.mp4`} type="video/mp4" />
                  Your browser does not support embedded video.
                </video>
                <span className={styles.reelLabel}>Live Sanctuary Experience</span>
              </div>
              <blockquote className={styles.scripture}>
                <p>“And they overcame him by the blood of the Lamb...”</p>
                <cite>— Revelation 12:11</cite>
              </blockquote>
            </div>
          </div>
          <div className={styles.pillars}>
            {pillars.map(({ icon, title, text }) => (
              <article className={styles.pillar} key={title}>
                <div className={styles.pillarIcon}><Icon name={icon} /></div>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={`${styles.container} ${styles.tallSection}`} id="leadership">
          <SectionHeading label="Servant Leadership" title="Our Leadership" text="Guided by faith, devoted to truth, and called to serve God's people with humility and compassion." />
          <article className={styles.pastor}>
            <div className={styles.portrait}>
              <Image src={`${assets}/pastor.jpeg`} alt="Lead Pastor" fill sizes="(max-width: 767px) 144px, 176px" />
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
                  <article className={styles.leader} key={leader.title}>
                    <div className={styles.portrait}>
                      <Image src={`${assets}/${leader.photo}`} alt={leader.title} fill sizes="(max-width: 767px) 112px, 128px" />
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
              <article className={styles.ministry} key={title}>
                <div className={styles.ministryPhoto}>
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
            {nextSteps.map(({ title, action, subject, text }, index) => (
              <li className={styles.step} key={title}>
                <span className={styles.stepNumber} aria-hidden="true">{index + 1}</span>
                <h3>{title}</h3>
                <p>{text}</p>
                <a href={`${contact}?subject=${encodeURIComponent(subject)}`}>{action} <Icon name="chevron_right" /></a>
              </li>
            ))}
          </ol>
        </section>

        <section className={`${styles.container} ${styles.givingSection}`} id="give">
          <div className={styles.giving}>
            <div className={styles.givingCopy}>
              <p className={styles.eyebrow}>Generosity &amp; Stewardship</p>
              <h2>Partner in the Mission of God.</h2>
              <p>Your faithful tithes and sacrificial offerings fund neighborhood relief, youth discipleship, gospel media, and church planting. Every seed you sow creates eternal harvest.</p>
            </div>
            <div className={styles.quickGive}>
              <div className={styles.quickGiveHeading}>
                <h3>Quick Give</h3>
                <span className={styles.badge}>General Tithes &amp; Offering</span>
              </div>
              <div className={styles.presets} role="group" aria-label="Giving amount">
                {givingAmounts.map((value) => (
                  <button key={value} type="button" aria-pressed={amount === value} onClick={() => setAmount(value)}>{pesos.format(value)}</button>
                ))}
              </div>
              <a className={styles.giveAction} href={`${contact}?subject=${encodeURIComponent("Giving inquiry: " + pesos.format(amount))}`}>
                <Icon name="favorite" /> Ask about giving {pesos.format(amount)}
              </a>
              <p className={styles.gcash}>Contact the church for its GCash details.</p>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={styles.container}>
          <div className={styles.footerGrid}>
            <div className={styles.footerBrand}>
              <a className={styles.brand} href="#home"><Image src={`${assets}/logo.jpg`} alt="" width={32} height={32} />{name}</a>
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
              <a className={styles.mediaLink} href="#watch"><Icon name="play_circle" /> Watch the sanctuary reel</a>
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
