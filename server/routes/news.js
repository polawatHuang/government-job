import { Router } from 'express';
import { ah, ok, HttpError } from '../middleware/http.js';
import { getNews, listNews, NEWS_CATEGORIES } from '../services/news.js';

const r = Router();
r.get('/', ah(async (req, res) => ok(res, { categories: NEWS_CATEGORIES, items: await listNews({ category: req.query.category, limit: Number(req.query.limit) || 30 }) })));
r.get('/:slug', ah(async (req, res) => {
  const p = await getNews(String(req.params.slug).slice(0, 120));
  if (!p) throw new HttpError(404, 'ไม่พบข่าวนี้');
  ok(res, p);
}));
export default r;
