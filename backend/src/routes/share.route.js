import { Router } from 'express';
import { publicTripPage } from '../controller/users/user.share.controller.js';

// Public, read-only "share my trip" page. The token is the only credential.
const shareRouter = Router();
shareRouter.get('/:token', publicTripPage);

export { shareRouter };
