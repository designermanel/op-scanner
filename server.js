const express = require('express');
const cors = require('cors');
const axios = require('axios');
const cheerio = require('cheerio');
const cron = require('node-cron');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = './alerts_data.json';

app.use(cors());
app.use(express.json());

function loadAlerts() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { return { alerts: [], email: '' }; }
}
function saveAlerts(data) { fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2)); }

async function scrapeCardmarket(cardName, cardCode) {
  const searchQuery = cardCode ? cardCode : cardName;
  const searchUrl = `https://www.cardmarket.com/en/OnePiece/Products/Search?searchString=${encodeURIComponent(searchQuery)}&sortBy=price_asc&perSite=20`;

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
    'Connection': 'keep-alive',
  };

  try {
    const searchRes = await axios.get(searchUrl, { headers, timeout: 10000 });
    const $ = cheerio.load(searchRes.data);

    let cardUrl = null;
    $('a[href*="/en/OnePiece/Products/Singles/"]').each((i, el) => {
      if (i === 0) cardUrl = 'https://www.cardmarket.com' + $(el).attr('href');
    });

    if (!cardUrl) return { error: 'not_found', message: 'Carta no encontrada en Cardmarket' };

    const cardRes = await axios.get(cardUrl, { headers, timeout: 10000 });
    const $c = cheerio.load(cardRes.data);

    const prices = {};

    // Extraer precios del panel de estadísticas de Cardmarket
    $c('dt').each((i, el) => {
      const key = $c(el).text().trim().toLowerCase();
      const val = $c(el).next('dd').text().trim();
      const num = parseFloat(val.replace(',', '.').replace(/[^0-9.]/g, ''));
      if (!isNaN(num)) {
        if (key.includes('trend')) prices.trend = num;
        if (key.includes('market price')) prices.market = num;
        if (key.includes('low') || key.includes('from') || key.includes('available from')) prices.min = prices.min || num;
      }
    });

    // Fallback: meta price
    if (!prices.min) {
      const metaPrice = $c('meta[property="product:price:amount"]').attr('content');
      if (metaPrice) prices.min = parseFloat(metaPrice);
    }

    prices.cardmarket_url = cardUrl;
    prices.scraped_at = new Date().toISOString();
    return prices;

  } catch(e) {
    console.error('Scraping error:', e.message);
    return { error: 'scrape_failed', message: e.message };
  }
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/api/price', async (req, res) => {
  const { name, code } = req.query;
  if (!name) return res.status(400).json({ error: 'name is required' });
  console.log(`[price] Buscando: ${name} (${code || 'sin codigo'})`);
  const prices = await scrapeCardmarket(name, code);
  res.json(prices);
});

app.post('/api/alerts', (req, res) => {
  const { alerts, email } = req.body;
  if (!Array.isArray(alerts)) return res.status(400).json({ error: 'alerts must be an array' });
  const data = loadAlerts();
  data.alerts = alerts;
  if (email) data.email = email;
  saveAlerts(data);
  res.json({ ok: true, count: alerts.length });
});

app.get('/api/alerts', (req, res) => { res.json(loadAlerts()); });

cron.schedule('0 * * * *', async () => {
  console.log('[cron] Comprobando alertas...');
  const data = loadAlerts();
  if (!data.alerts?.length) return;

  const triggered = [];
  for (const alert of data.alerts) {
    if (!alert.active) continue;
    const prices = await scrapeCardmarket(alert.card.name, alert.card.code);
    if (prices.error || !prices.min) continue;
    const min = parseFloat(prices.min);
    const hit = (alert.type === 'below' && min < alert.price) || (alert.type === 'above' && min > alert.price);
    if (hit) { triggered.push({ alert, currentPrice: min }); }
    await new Promise(r => setTimeout(r, 2000));
  }

  if (triggered.length && data.email) await sendEmailNotifications(triggered, data.email);
});

async function sendEmailNotifications(triggered, email) {
  const RESEND_KEY = process.env.RESEND_API_KEY;
  if (!RESEND_KEY) { console.log('[email] RESEND_API_KEY no configurada'); return; }

  const items = triggered.map(({ alert, currentPrice }) => {
    const dir = alert.type === 'below' ? 'bajo a' : 'subio a';
    return `<li><strong>${alert.card.name_es || alert.card.name}</strong> ${dir} <strong>${currentPrice.toFixed(2)} euros</strong> (umbral: ${alert.price.toFixed(2)} euros)</li>`;
  }).join('');

  try {
    await axios.post('https://api.resend.com/emails', {
      from: 'OP Scanner <noreply@tudominio.com>',
      to: [email],
      subject: `Alerta de precio One Piece TCG (${triggered.length} carta${triggered.length > 1 ? 's' : ''})`,
      html: `<h2>Alertas de precio</h2><ul>${items}</ul>`
    }, { headers: { Authorization: `Bearer ${RESEND_KEY}` } });
    console.log(`[email] Enviado a ${email}`);
  } catch(e) { console.error('[email] Error:', e.message); }
}

app.listen(PORT, () => console.log(`OP Scanner backend en puerto ${PORT}`));
