import serverlessExpress from '@codegenie/serverless-express';
import { createRuntime } from './runtime.js';
import { withGatewayEvent } from './jsonBody.js';

async function buildCloudApp() {
  const { app } = await createRuntime({
    ...process.env,
    AUTH_MODE: 'cognito',
    STORE_MODE: 'dynamodb',
    PDF_MODE: 's3',
    ALLOW_EXTERNAL_EXTRACTION: 'false',
  });
  return app;
}

export function createLambdaHandler(buildApp = buildCloudApp) {
  let adapter;
  return async function handler(event, context) {
    try {
      adapter ??= buildApp()
        .then((app) => serverlessExpress({ app, respondWithErrors: false }))
        .catch((error) => {
          adapter = undefined;
          throw error;
        });
      const invoke = await adapter;
      const response = await withGatewayEvent(event, () => invoke(event, context));
      console.log(
        JSON.stringify({
          event: 'http_request',
          requestId: context?.awsRequestId,
          routeKey: event.requestContext?.routeKey,
          status: response.statusCode,
        }),
      );
      return response;
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'runtime_failed',
          requestId: context?.awsRequestId,
          name: error?.name,
        }),
      );
      return {
        statusCode: 503,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: JSON.stringify({
          code: 'SERVICE_UNAVAILABLE',
          message: 'The service is temporarily unavailable.',
        }),
      };
    }
  };
}

export const handler = createLambdaHandler();
