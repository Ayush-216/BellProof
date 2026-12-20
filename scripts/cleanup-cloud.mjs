import {
  awsArgs,
  cloudOptions,
  parseArgs,
  requireCommand,
  run,
  stackOutputs,
} from './cloud-common.mjs';

const args = parseArgs();
const options = cloudOptions(args);
if (args.confirm !== options.candidate) {
  throw new Error(
    `Refusing cleanup. Re-run with --confirm ${options.candidate} after confirming this is your candidate stack.`,
  );
}
requireCommand('aws');
let outputs = null;
try {
  outputs = stackOutputs(options);
} catch {
  console.log(`Stack ${options.stackName} was not found; nothing to clean up.`);
  process.exit(0);
}

if (outputs.PdfBucketName) {
  console.log(`Emptying private bucket ${outputs.PdfBucketName}...`);
  run('aws', ['s3', 'rm', `s3://${outputs.PdfBucketName}`, '--recursive', ...awsArgs(options)]);
}

console.log(`Deleting stack ${options.stackName}...`);
run('aws', [
  'cloudformation',
  'delete-stack',
  '--stack-name',
  options.stackName,
  ...awsArgs(options),
]);
run('aws', [
  'cloudformation',
  'wait',
  'stack-delete-complete',
  '--stack-name',
  options.stackName,
  ...awsArgs(options),
]);
console.log('Candidate stack deleted. Verify the SAM deployment bucket and any retained logs in the AWS console.');
