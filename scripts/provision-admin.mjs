import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { awsRequestHandler, cloudOptions, parseArgs, stackOutputs } from './cloud-common.mjs';

const args = parseArgs();
const options = cloudOptions(args);
const email = String(args.email ?? process.env.BELLPROOF_ADMIN_EMAIL ?? '').trim().toLowerCase();
const password = process.env.BELLPROOF_ADMIN_PASSWORD;
if (!email || !password) {
  throw new Error(
    'Set BELLPROOF_ADMIN_EMAIL and BELLPROOF_ADMIN_PASSWORD in the environment. Do not pass the password as a command-line argument.',
  );
}
if (password.length < 12) throw new Error('Admin password must be at least 12 characters.');

const outputs = stackOutputs(options);
const userPoolId = outputs.UserPoolId;
process.env.AWS_REGION = options.region;
if (options.profile) process.env.AWS_PROFILE = options.profile;
const client = new CognitoIdentityProviderClient({ region: options.region, requestHandler: awsRequestHandler() });

try {
  await client.send(
    new AdminCreateUserCommand({
      UserPoolId: userPoolId,
      Username: email,
      MessageAction: 'SUPPRESS',
      UserAttributes: [
        { Name: 'email', Value: email },
        { Name: 'email_verified', Value: 'true' },
      ],
    }),
  );
  console.log(`Created Cognito user ${email}.`);
} catch (error) {
  if (error.name !== 'UsernameExistsException') throw error;
  console.log(`Cognito user ${email} already exists; updating role and password.`);
}

await client.send(
  new AdminSetUserPasswordCommand({
    UserPoolId: userPoolId,
    Username: email,
    Password: password,
    Permanent: true,
  }),
);
await client.send(
  new AdminAddUserToGroupCommand({ UserPoolId: userPoolId, Username: email, GroupName: 'admin' }),
);
try {
  await client.send(
    new AdminRemoveUserFromGroupCommand({
      UserPoolId: userPoolId,
      Username: email,
      GroupName: 'parent',
    }),
  );
} catch {
  // The user may never have been in the parent group.
}
console.log(`Provisioned ${email} in the admin group for stack ${options.stackName}.`);
