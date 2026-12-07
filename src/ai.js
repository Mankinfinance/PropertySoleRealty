// Optional Claude features: rewrite a message, and turn a pasted enquiry into a contact and deal.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
const client = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;
export const aiReady = () => !!client;

// Server-side fallback: if the model declines, the API retries on a fallback model in the same call.
const base = { model: MODEL, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: { effort: 'low' } };

const AGENCY = 'Sole Real Estate, a property management and sales agency in South West Sydney, NSW, Australia';

export async function rewrite({ text, instruction, ch, recipient }) {
  if (!client) throw new Error('Claude is not set up on this server');
  const r = await client.beta.messages.create({
    ...base,
    max_tokens: 4000,
    system: `You write ${ch} messages for ${AGENCY}. Use Australian spelling and a warm, professional tone. Keep every fact, name, date, address and amount exactly as given. Never use em dashes. ${ch === 'SMS' ? 'Keep it under 300 characters.' : ''} Reply with the message text only, no preamble.`,
    messages: [{ role: 'user', content: `Recipient: ${recipient || 'unknown'}\nInstruction: ${instruction || 'Polish it and keep it natural'}\n\nMessage:\n${text}` }]
  });
  if (r.stop_reason === 'refusal') throw new Error('Claude declined this rewrite');
  return r.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
}

const Capture = z.object({
  name: z.string(),
  phone: z.string(),
  email: z.string(),
  suburb: z.string(),
  type: z.enum(['Owner', 'Tenant', 'Lead', 'Vendor', 'Buyer', 'Applicant', 'Tradie', 'Other']),
  pipe: z.enum(['mgmt', 'sales', 'lease', 'none']),
  title: z.string(),
  value: z.number(),
  task: z.string(),
  taskDue: z.string(),
  summary: z.string()
});

export async function capture(note, today) {
  if (!client) throw new Error('Claude is not set up on this server');
  const r = await client.beta.messages.parse({
    ...base,
    max_tokens: 2000,
    output_config: { ...base.output_config, format: zodOutputFormat(Capture) },
    system: `You are the intake assistant for ${AGENCY}. Today is ${today}. Read the note and fill every field; use an empty string when unknown. pipe: mgmt = a landlord who wants a property managed, sales = wants to sell or a sales appraisal, lease = wants to rent a property, none = anything else. value: yearly management fee estimate for mgmt (weekly rent x 52 x 6.5%), expected price for sales, weekly rent for lease, otherwise 0. task: the follow up you would do next. taskDue: YYYY-MM-DD.`,
    messages: [{ role: 'user', content: note }]
  });
  if (r.stop_reason === 'refusal' || !r.parsed_output) throw new Error('Claude could not read this note');
  return r.parsed_output;
}
