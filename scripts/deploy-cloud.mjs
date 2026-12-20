import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  awsArgs,
  cloudOptions,
  execNodeScript,
  npmCommand,
  parseArgs,
  requireCommand,
  root,
  run,
  runJson,
  saveConfig,
  stackOutputs,
  zipDirectory,
} from './cloud-common.mjs';
import { seedCloud } from './seed-cloud.mjs';

const args = parseArgs();
const options = cloudOptions(args);
const budgetEmail = args['budget-email'] ?? process.env.BELLPROOF_BUDGET_EMAIL ?? '';
const monthlyBudget = args['monthly-budget'] ?? process.env.BELLPROOF_MONTHLY_BUDGET_USD ?? '20';
const enableExternal = args['enable-external-extraction'] === true ? 'true' : 'false';

console.log(`BellProof Step 6 candidate: ${options.candidate}`);
console.log(
  `Stack: ${options.stackName}; region: ${options.region}; profile: ${options.profile ?? 'ambient'}`,
);
console.log(requireCommand('aws'));
console.log(requireCommand('sam'));

const identity = runJson('aws', ['sts', 'get-caller-identity', ...awsArgs(options), '--output', 'json']);
console.log(`AWS account: ${identity.Account}; caller ARN: ${identity.Arn}`);

// Read-only readiness checks. These prove authentication and service access,
// not create permissions or credit coverage; SAM/CloudFormation reports the
// latter during deployment.
for (const [label, command] of [
  ['Amplify', ['amplify', 'list-apps', '--max-results', '1']],
  ['Cognito', ['cognito-idp', 'list-user-pools', '--max-results', '1']],
  ['DynamoDB', ['dynamodb', 'list-tables', '--limit', '1']],
  ['Lambda', ['lambda', 'list-functions', '--max-items', '1']],
  ['API Gateway', ['apigatewayv2', 'get-apis', '--max-results', '1']],
  ['S3', ['s3api', 'list-buckets']],
]) {
  runJson('aws', [...command, ...awsArgs(options), '--output', 'json']);
  console.log(`Readiness check passed: ${label}`);
}

try {
  const budgets = runJson('aws', [
    'budgets',
    'describe-budgets',
    '--account-id',
    identity.Account,
    ...awsArgs(options),
    '--output',
    'json',
  ]);
  console.log(`Existing AWS budgets visible: ${budgets.Budgets?.length ?? 0}`);
  if (!budgets.Budgets?.length && !budgetEmail) {
    console.warn(
      'No budget alert is visible and no --budget-email was supplied. Confirm credit expiry, eligible services and budget alerts in the AWS console before continuing.',
    );
  }
} catch (error) {
  console.warn(`Budget readiness could not be read (${error.message.split('\n')[0]}).`);
  if (!budgetEmail) {
    console.warn('Confirm budget alerts and credit coverage manually before provisioning.');
  }
}

execNodeScript('scripts/package-lambda.mjs');

function samDeploy(allowedOrigin) {
  const parameters = [
    `CandidateName=${options.candidate}`,
    `AllowedOrigin=${allowedOrigin}`,
    `EnableExternalExtraction=${enableExternal}`,
    `MonthlyBudgetUsd=${monthlyBudget}`,
  ];
  if (budgetEmail) parameters.push(`BudgetAlertEmail=${budgetEmail}`);
  run('sam', [
    'deploy',
    '--template-file',
    'infra/template.yaml',
    '--stack-name',
    options.stackName,
    '--region',
    options.region,
    ...(options.profile ? ['--profile', options.profile] : []),
    '--capabilities',
    'CAPABILITY_IAM',
    '--resolve-s3',
    '--no-confirm-changeset',
    '--no-fail-on-empty-changeset',
    '--parameter-overrides',
    ...parameters,
    '--tags',
    'Project=BellProof',
    'Step=6',
    `Candidate=${options.candidate}`,
  ]);
}

let outputs;
try {
  outputs = stackOutputs(options);
} catch {
  outputs = null;
}
samDeploy(outputs?.AmplifyUrl ?? 'https://placeholder.invalid');
outputs = stackOutputs(options);

await seedCloud({
  tableName: outputs.TableName,
  bucket: outputs.PdfBucketName,
  region: options.region,
  profile: options.profile,
});

if (!outputs.AmplifyUrl) throw new Error('Stack did not output AmplifyUrl.');
samDeploy(outputs.AmplifyUrl);
outputs = stackOutputs(options);

const buildEnv = {
  ...process.env,
  VITE_API_MODE: 'http',
  VITE_API_BASE_URL: outputs.ApiEndpoint,
  VITE_COGNITO_USER_POOL_ID: outputs.UserPoolId,
  VITE_COGNITO_CLIENT_ID: outputs.UserPoolClientId,
};
run(npmCommand(), ['run', 'build'], { env: buildEnv });

mkdirSync(join(root, '.build'), { recursive: true });
const artifact = join(root, '.build', 'amplify.zip');
zipDirectory(join(root, 'web', 'dist'), artifact);

const deployment = runJson('aws', [
  'amplify',
  'create-deployment',
  '--app-id',
  outputs.AmplifyAppId,
  '--branch-name',
  'main',
  ...awsArgs(options),
  '--output',
  'json',
]);
const upload = await fetch(deployment.zipUploadUrl, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/zip' },
  body: readFileSync(artifact),
});
if (!upload.ok) throw new Error(`Amplify artifact upload failed with HTTP ${upload.status}.`);

runJson('aws', [
  'amplify',
  'start-deployment',
  '--app-id',
  outputs.AmplifyAppId,
  '--branch-name',
  'main',
  '--job-id',
  deployment.jobId,
  ...awsArgs(options),
  '--output',
  'json',
]);

const deadline = Date.now() + 10 * 60 * 1000;
let job;
do {
  await new Promise((resolve) => setTimeout(resolve, 5000));
  job = runJson('aws', [
    'amplify',
    'get-job',
    '--app-id',
    outputs.AmplifyAppId,
    '--branch-name',
    'main',
    '--job-id',
    deployment.jobId,
    ...awsArgs(options),
    '--output',
    'json',
  ]).job;
  console.log(`Amplify deployment ${deployment.jobId}: ${job.summary.status}`);
  if (['FAILED', 'CANCELLED'].includes(job.summary.status)) {
    throw new Error(`Amplify deployment ${job.summary.status}. Check the Amplify console logs.`);
  }
} while (job.summary.status !== 'SUCCEED' && Date.now() < deadline);
if (job.summary.status !== 'SUCCEED') throw new Error('Amplify deployment timed out.');

const health = await fetch(`${outputs.ApiEndpoint}/health`);
if (!health.ok) throw new Error(`API health check failed with HTTP ${health.status}.`);

const config = {
  candidate: options.candidate,
  region: options.region,
  profile: options.profile,
  stackName: options.stackName,
  accountId: identity.Account,
  extractionMode: enableExternal === 'true' ? 'bedrock' : 'reviewed',
  outputs,
  amplifyJobId: deployment.jobId,
  deployedAt: new Date().toISOString(),
};
saveConfig(config);

console.log('\nBellProof Step 6 candidate deployed.');
console.log(`Amplify: ${outputs.AmplifyUrl}`);
console.log(`API: ${outputs.ApiEndpoint}`);
console.log(`Stack: ${options.stackName} (${options.region})`);
console.log('Next: provision an admin, then run npm run cloud:verify.');
