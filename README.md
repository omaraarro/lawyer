# Lawyer website (static)

Plain HTML + one CSS file. No framework, no build step, ~70 KB total before gzip.

- `index.html`: Arabic (RTL), main page
- `fr.html`: French version
- `article.html`: blog article template (copy it for each new article)
- `styles.css`: shared styles (works for RTL and LTR)

## Before going live
1. Replace every yellow-highlighted placeholder (surname, city/bar, address, phone, email, year, education).
2. Set the WhatsApp number in the `const WA=` line at the bottom of `index.html` and `fr.html`, and the `tel:` / `wa.me` links.
3. Replace `https://example.ma` with the real domain (canonical, hreflang, JSON-LD, sitemap.xml, robots.txt).
4. Add a real photo as WebP (about 600x750, under 60 KB) in place of the portrait placeholder.
5. Get the bar council president's authorization for the website (Law 28.08 rules on lawyer publicity).
6. For extra speed: self-host the IBM Plex Sans Arabic font (woff2) instead of Google Fonts.

## Hosting
Any static host works: Netlify, Cloudflare Pages, Vercel or GitHub Pages (free, global CDN, HTTPS).

## Tableau de bord (articles)

- Adresse : https://elkhalifiabdelkrim.com/admin/
- Identifiant : `karimadmin`. Le mot de passe est stocké uniquement sous forme de hachage PBKDF2 (`ADMIN_HASH`) et peut être changé depuis le tableau de bord (bouton « Mot de passe »).
- Les articles sont stockés dans la base D1 `lawyer-db` ; le Worker (`src/worker.js`) affiche `/articles`, `/articles/fr`, `/articles/<id>`, le sitemap et les 3 derniers articles sur l'accueil.

### Autres sections du tableau de bord
- **Accueil** : agenda des 7 prochains jours, demandes à traiter, visites des 30 derniers jours (sans robots ni visites de l'administrateur).
- **Demandes** : demandes envoyées par le formulaire du site (`POST /api/contact`, anti-spam + 5/heure/IP), statut, note interne, boutons Appeler/WhatsApp, « Fixer le RDV ». Conservées 12 mois maximum.
- **Agenda** : rendez-vous, audiences, expertises.
- **Cabinet** : téléphone, WhatsApp, e-mail, adresse, horaires et annonce en haut du site (appliqués par le Worker, cache 60 s).
