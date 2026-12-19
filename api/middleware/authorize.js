import { readFileSync } from 'node:fs'
import cedar from '@cedar-policy/cedar-wasm/nodejs'

const policyFile = new URL('../policies/access.cedar', import.meta.url)
const policies = { staticPolicies: readFileSync(policyFile, 'utf8') }
if (cedar.checkParsePolicySet(policies).type !== 'success') {
  throw new Error('Invalid Cedar policy in policies/access.cedar')
}

export function isAllowed(role, action) {
  if (!role) return false
  const result = cedar.isAuthorized({
    principal: { type: 'Role', id: role },
    action: { type: 'Action', id: action },
    resource: { type: 'Board', id: 'delhi' },
    context: {},
    entities: [],
    policies
  })
  return result.type === 'success' &&
    result.response.decision === 'allow' &&
    result.response.diagnostics.errors.length === 0
}

export function authorize(action) {
  return (req, res, next) => {
    // Only for the loopback demo. A hosted app needs a verified identity here.
    const role = req.get('X-Demo-Role')
    res.set('Cache-Control', 'no-store')
    if (!isAllowed(role, action)) {
      return res.status(403).json({
        code: 'FORBIDDEN',
        message: 'This action is unavailable for the selected demo role.'
      })
    }
    res.locals.role = role
    next()
  }
}
