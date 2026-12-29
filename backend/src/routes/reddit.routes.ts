import { Router } from 'express';
import { RedditController } from '../controllers/reddit.controller';
import { ensureAuthenticated } from '../middlewares/ensure-authenticated';

const redditRoutes = Router();
const redditController = new RedditController();

redditRoutes.post('/reddit/fetch', ensureAuthenticated, redditController.handle);

// Integração local com RedditUltimateContentExtractor (Python/SeleniumBase)
redditRoutes.get('/reddit/extractor/status', ensureAuthenticated, redditController.extractorStatus);
redditRoutes.post('/reddit/extractor/run', ensureAuthenticated, redditController.runExtractor);
redditRoutes.post('/reddit/extractor/stop', ensureAuthenticated, redditController.stopExtractor);
redditRoutes.post(
  '/reddit/extractor/extract-url',
  ensureAuthenticated,
  redditController.extractUrl,
);
redditRoutes.get('/reddit/extractor/batches', ensureAuthenticated, redditController.listBatches);
redditRoutes.get(
  '/reddit/extractor/batches/:filename',
  ensureAuthenticated,
  redditController.getBatch,
);

// Biblioteca local SQLite de posts do Reddit sincronizada com output_lotes/
redditRoutes.get('/reddit/posts', ensureAuthenticated, redditController.listPosts);
redditRoutes.post('/reddit/posts/sync', ensureAuthenticated, redditController.syncPosts);
redditRoutes.delete('/reddit/posts/:id', ensureAuthenticated, redditController.deletePost);

export { redditRoutes };
