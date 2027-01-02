// The lead commands open the kernel pools when their modules load. A suite declares its pool size
// first, so each command is loaded by the case that runs it, as the database kernel is.
type Payment = typeof import('../../../../../domain-leads/src/payment');
type Decision = typeof import('../../../../../domain-leads/src/cash-decision');
type Conversion = typeof import('../../../../../domain-leads/src/convert');

export const startPayment: Payment['startPayment'] = async (...args) => {
  const commands = await import('../../../../../domain-leads/src/payment');
  return commands.startPayment(...args);
};

export const decideCash: Decision['decideCash'] = async (...args) => {
  const commands = await import('../../../../../domain-leads/src/cash-decision');
  return commands.decideCash(...args);
};

export const convertLeadToMember: Conversion['convertLeadToMember'] = async (...args) => {
  const commands = await import('../../../../../domain-leads/src/convert');
  return commands.convertLeadToMember(...args);
};
