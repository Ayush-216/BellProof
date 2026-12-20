import { createPostConfirmation } from './cloud/auth.js';

const postConfirmation = createPostConfirmation();
export const handler = (event) => postConfirmation(event);
