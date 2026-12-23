import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  A11ySnapshot,
  AgentQuestion,
  ComputerAction,
  ExecutedActionRecord,
  ExecutionModeId,
  OverlayAnnotation,
  OverlayState,
  ReasoningStepRecord,
  SessionStreamEvent,
} from '../../shared/types';
import { EXECUTION_MODES } from '../../shared/modes';
import { SendCommandRequest, SendCommandResponse } from '../../shared/ipc';
import { LocalStore } from '../db/store';
import { OSDriver } from '../os/driver';
import { AIProviderRegistry } from '../ai/providers';
import { SkillManager } from '../skills/manager';
import { McpClientManager } from '../mcp/mcpClient';
import { evaluateGuardrail } from '../security/guardrails';

export interface OrchestratorHooks {
  onSessionEvent?: (event: SessionStreamEvent) => void;
  onOverlayUpdate?: (state: OverlayState) => void;
  captureScreenshotBase64?: () => Promise<string | undefined>;
  openFile?: (filePath: string) => Promise<string | void>;
  documentsDir?: string;
}

export class SessionOrchestrator {
  private currentAbort: AbortController | null = null;
  private stepAbort: AbortController | null = null;
  private liveSteeringQueue: string[] = [];
  private pendingQuestion: {
    question: AgentQuestion;
    resolve: (answer: string) => void;
    reject: (err: Error) => void;
  } | null = null;
  private overlayState: OverlayState;
  private skills?: SkillManager;
  private mcpClient?: McpClientManager;

  constructor(
    private store: LocalStore,
    private osDriver: OSDriver,
    private providers: AIProviderRegistry,
    private hooks: OrchestratorHooks = {},
    skills?: SkillManager,
    mcpClient?: McpClientManager,
  ) {
    this.skills = skills;
    this.mcpClient = mcpClient;
    this.overlayState = {
      active: false,
      mode: 'hybrid',
      status: 'idle',
      cursor: { visible: false, x: 0, y: 0, clicking: false },
      annotations: [],
    };
  }

  /**
   * Mid-flight user steering: queues an instruction into the active agent loop.
   * When interruptCurrent is false, Chute finishes the current atomic action and applies the
   * steering immediately on the next cycle without killing flow.
   * When interruptCurrent is true, aborts the current in-flight model step immediately and pivots.
   */
  queueSteering(instruction: string, interruptCurrent = false): boolean {
    const clean = instruction.trim();
    if (!clean || !this.currentAbort) return false;
    this.liveSteeringQueue.push(clean);
    if (interruptCurrent && this.stepAbort) {
      this.stepAbort.abort(new Error('Live user steer pivot'));
    }
    this.hooks.onSessionEvent?.({
      sessionId: 'active',
      mode: this.store.getSettings().activeMode,
      status: 'thinking',
      message: interruptCurrent ? `Pivoting immediately: "${clean}"` : `Queued steering: "${clean}"`,
      timestamp: Date.now(),
    });
    return true;
  }

  private async fetchReadableUrl(rawUrl: string): Promise<string> {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('fetch_url only supports http:// and https:// URLs');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(parsed.toString(), {
        headers: {
          'User-Agent': 'Chute/0.2 (Computering Assistant)',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json',
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching ${parsed.toString()}`);
      }
      const raw = await res.text();
      // Extract article/page links before stripping tags
      const linkMatches: string[] = [];
      const linkRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = linkRe.exec(raw)) !== null && linkMatches.length < 25) {
        const href = m[1];
        const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (label.length >= 12 && !href.startsWith('#') && !href.startsWith('javascript:')) {
          try {
            const abs = new URL(href, parsed).toString();
            linkMatches.push(`- ${label.slice(0, 90)} (${abs})`);
          } catch {
            // ignore invalid href
          }
        }
      }
      const cleaned = raw
        .replace(/<(script|style|noscript|svg|head)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<\/(p|div|h1|h2|h3|h4|li|article|section|br)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/[ \t]+/g, ' ')
        .replace(/\n\s*\n+/g, '\n')
        .trim();

      const linksSection = linkMatches.length > 0 ? `\nLINKS:\n${linkMatches.join('\n')}` : '';
      return `${cleaned.slice(0, 3200)}${linksSection}`.slice(0, 4200);
    } finally {
      clearTimeout(timer);
    }
  }

  private resolveDocumentPath(filePath: string): string {
    const baseDir = this.hooks.documentsDir || path.join(os.homedir(), 'Documents', 'Chute');
    const trimmed = filePath.trim();
    if (path.isAbsolute(trimmed)) return trimmed;
    const inBase = path.join(baseDir, path.basename(trimmed));
    if (fs.existsSync(inBase)) return inBase;
    return path.join(baseDir, trimmed);
  }

  private saveDocumentToDisk(filename: string, content: string, format?: 'md' | 'txt' | 'json'): string {
    const baseDir = this.hooks.documentsDir || path.join(os.homedir(), 'Documents', 'Chute');
    if (!fs.existsSync(baseDir)) {
      fs.mkdirSync(baseDir, { recursive: true });
    }
    const ext = format || (path.extname(filename).replace('.', '') as 'md' | 'txt' | 'json') || 'md';
    const rawBase = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
    const finalName = rawBase.endsWith(`.${ext}`) ? rawBase : `${rawBase}.${ext}`;
    const fullPath = path.join(baseDir, finalName);
    fs.writeFileSync(fullPath, content, 'utf8');
    return fullPath;
  }

  getOverlayState(): OverlayState {
    return this.overlayState;
  }

  clearOverlay(): void {
    this.overlayState = {
      ...this.overlayState,
      active: false,
      status: 'idle',
      cursor: { ...this.overlayState.cursor, visible: false, clicking: false },
      annotations: [],
      caption: undefined,
    };
    this.hooks.onOverlayUpdate?.(this.overlayState);
  }

  setCaption(text: string | null, subtitle?: string): void {
    const settings = this.store.getSettings();
    this.overlayState = {
      ...this.overlayState,
      caption: text
        ? {
            id: crypto.randomUUID(),
            text,
            subtitle,
            mode: settings.activeMode,
            visible: true,
            updatedAt: Date.now(),
          }
        : undefined,
    };
    this.hooks.onOverlayUpdate?.(this.overlayState);
  }

  answerQuestion(questionId: string, answer: string): boolean {
    if (!this.pendingQuestion) return false;
    if (questionId && this.pendingQuestion.question.id !== questionId) return false;
    const { resolve } = this.pendingQuestion;
    this.pendingQuestion = null;
    resolve(answer.trim());
    return true;
  }

  private waitForUserAnswer(
    question: AgentQuestion,
    signal: AbortSignal,
    emit: (partial: Omit<SessionStreamEvent, 'sessionId' | 'mode' | 'timestamp'>) => void,
    pushOverlay: (patch: Partial<OverlayState>) => void,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error('Interrupted'));
        return;
      }
      const onAbort = () => {
        if (this.pendingQuestion?.question.id === question.id) {
          this.pendingQuestion = null;
        }
        emit({ status: 'interrupted', pendingQuestion: null });
        reject(new Error('Interrupted'));
      };
      signal.addEventListener('abort', onAbort, { once: true });

      this.pendingQuestion = {
        question,
        resolve: (ans) => {
          signal.removeEventListener('abort', onAbort);
          emit({
            status: 'thinking',
            message: `Answered: "${ans}"`,
            pendingQuestion: null,
          });
          resolve(ans);
        },
        reject: (err) => {
          signal.removeEventListener('abort', onAbort);
          emit({ status: 'interrupted', pendingQuestion: null });
          reject(err);
        },
      };

      pushOverlay({ active: true, status: 'question' });
      emit({
        status: 'question',
        message: question.question,
        pendingQuestion: question,
      });
    });
  }

  interrupt(): boolean {
    if (this.pendingQuestion) {
      const pending = this.pendingQuestion;
      this.pendingQuestion = null;
      pending.reject(new Error('Interrupted by user'));
    }
    if (!this.currentAbort) {
      this.clearOverlay();
      return false;
    }
    this.currentAbort.abort(new Error('Interrupted by user'));
    this.currentAbort = null;
    this.overlayState = {
      ...this.overlayState,
      active: false,
      status: 'interrupted',
      cursor: { ...this.overlayState.cursor, visible: false, clicking: false },
    };
    this.hooks.onOverlayUpdate?.(this.overlayState);
    return true;
  }

  async runCommand(req: SendCommandRequest): Promise<SendCommandResponse> {
    // Barge-in: abort any previous in-flight command immediately
    if (this.currentAbort) {
      this.currentAbort.abort(new Error('Superseded by newer command'));
    }

    const abortController = new AbortController();
    this.currentAbort = abortController;
    const { signal } = abortController;

    const settings = this.store.getSettings();
    const mode: ExecutionModeId = req.mode ?? settings.activeMode;
    const modeDef = EXECUTION_MODES[mode];
    const dryRun = req.dryRun ?? settings.dryRun;

    const sessionId =
      req.sessionId ??
      this.store.createSession(req.prompt, mode, settings.activeProvider).id;

    const startedAt = performance.now();
    this.store.recordInteraction(sessionId, 'user', req.prompt, mode, 0);

    const emit = (partial: Omit<SessionStreamEvent, 'sessionId' | 'mode' | 'timestamp'>) => {
      this.hooks.onSessionEvent?.({
        sessionId,
        mode,
        timestamp: Date.now(),
        ...partial,
      });
    };

    const pushOverlay = (patch: Partial<OverlayState>) => {
      this.overlayState = { ...this.overlayState, mode, ...patch };
      this.hooks.onOverlayUpdate?.(this.overlayState);
    };

    emit({ status: 'thinking', message: `Gathering context in ${modeDef.name} mode...` });
    pushOverlay({ active: true, status: 'thinking' });

    try {
      const MAX_STEPS = Math.max(1, Math.min(20, settings.maxAgentSteps || 12));
      const previousSteps: string[] = [];
      const savedFiles: string[] = [];
      this.liveSteeringQueue = [];
      let verifierFeedback: string | undefined;
      let verified = false;
      let verifierModelLabel: string | undefined;
      let stepsExecuted = 0;
      let totalExecutedCount = 0;
      let firstTtfaMs = 0;
      let totalTokensEst = 0;
      let totalPromptTokens = 0;
      let totalCompletionTokens = 0;
      let anyTokensEstimated = false;
      const reasoningTrace: ReasoningStepRecord[] = [];
      let lastPlanSummary = '';
      let lastPlanAnswer: string | undefined;
      let lastUsedProviderId: SendCommandResponse['usedProviderId'];
      let lastUsedModel: string | undefined;
      let lastUsedModelLabel: string | undefined;
      let lastFailoverUsed = false;
      let lastAttempts: SendCommandResponse['failoverAttempts'];
      let lastInteractionId = '';
      const annotations: OverlayAnnotation[] = [...this.overlayState.annotations.slice(-4)];

      for (let step = 1; step <= MAX_STEPS; step++) {
        if (signal.aborted) throw new Error('Interrupted');
        stepsExecuted = step;

        const stepController = new AbortController();
        this.stepAbort = stepController;
        const onRunAbort = () => stepController.abort(new Error('Interrupted'));
        signal.addEventListener('abort', onRunAbort, { once: true });

        // Drain any live user steering notes queued without interrupting flow
        const liveSteering = this.liveSteeringQueue.splice(0, this.liveSteeringQueue.length);

        // Phase 1: Mode-aware speculative context capture
        let a11ySnapshot: A11ySnapshot | undefined;
        let screenshotBase64 = step === 1 ? req.screenshotBase64 : undefined;

        const tasks: Promise<void>[] = [];
        if (modeDef.usesAccessibilityTree) {
          tasks.push(
            this.osDriver.inspectA11yTree().then((snap) => {
              a11ySnapshot = snap;
            }),
          );
        }
        if (modeDef.usesVideoStream && !screenshotBase64 && this.hooks.captureScreenshotBase64) {
          tasks.push(
            this.hooks.captureScreenshotBase64().then((img) => {
              screenshotBase64 = img;
            }),
          );
        }

        await Promise.all(tasks);
        if (signal.aborted) throw new Error('Interrupted');

        const activeSkills = this.skills
          ? this.skills.findRelevantSkills(req.prompt, a11ySnapshot?.windowTitle, a11ySnapshot?.processName)
          : [];
        const memories = this.store.listMemories(12);

        if (settings.verbosity !== 'minimal' || step === 1) {
          emit({
            status: 'thinking',
            message:
              liveSteering.length > 0
                ? `Step ${step}: Applying live user steering ("${liveSteering[0]}")...`
                : verifierFeedback
                  ? `Step ${step}: Acting on verifier steering...`
                  : step > 1
                    ? `Step ${step}: Observing updated screen...`
                    : a11ySnapshot
                      ? `Indexed ${a11ySnapshot.nodes.length} UI elements (${a11ySnapshot.captureDurationMs}ms)${
                          activeSkills.length ? ` · ${activeSkills.length} skill(s)` : ''
                        }`
                      : 'Streaming visual context to model...',
            a11yCount: a11ySnapshot?.nodes.length ?? 0,
          });
        }

        // Phase 2: Plan actions with failover chain or single active provider
        let plan;
        try {
          plan = await this.providers.planWithFailover(
            {
              prompt: req.prompt,
              mode,
              sessionId,
              a11y: a11ySnapshot,
              screenshotBase64,
              stepNumber: step,
              previousSteps,
              verifierFeedback,
              liveSteering,
              memories,
              activeSkills,
              mcpTools: this.mcpClient?.getAllTools(),
              signal: stepController.signal,
            },
            {
              autoFailover: settings.autoFailover,
              preferredProviderId: settings.activeProvider,
            },
          );
        } catch (stepErr) {
          signal.removeEventListener('abort', onRunAbort);
          // If only the step was aborted by live user steer pivot, immediately continue to next step!
          if (!signal.aborted && stepController.signal.aborted && this.liveSteeringQueue.length > 0) {
            continue;
          }
          throw stepErr;
        }
        signal.removeEventListener('abort', onRunAbort);
        this.stepAbort = null;
        verifierFeedback = undefined;

        if (signal.aborted) throw new Error('Interrupted');

        const stepStart = performance.now();
        const stepTtfa = Math.max(1, Math.round(stepStart - startedAt));
        if (step === 1) firstTtfaMs = stepTtfa;
        const stepPromptTok = plan.promptTokens ?? Math.ceil(req.prompt.length / 4);
        const stepCompletionTok = plan.completionTokens ?? Math.max(1, plan.tokensEst);
        totalPromptTokens += stepPromptTok;
        totalCompletionTokens += stepCompletionTok;
        totalTokensEst += stepPromptTok + stepCompletionTok;
        if (plan.tokensEstimated !== false) anyTokensEstimated = true;
        const stepActionsLog: ReasoningStepRecord['actions'] = [];
        let askedUserThisStep = false;
        let userCancelledQuestion = false;
        let mcpNeedsRetry = false;
        lastPlanSummary = plan.summary;
        if (plan.answer) lastPlanAnswer = plan.answer;
        lastUsedProviderId = plan.usedProviderId;
        lastUsedModel = plan.usedModel;
        lastUsedModelLabel = plan.usedModelLabel;
        lastFailoverUsed = plan.failoverUsed;
        lastAttempts = plan.attempts;

        const assistantInteraction = this.store.recordInteraction(
          sessionId,
          'assistant',
          plan.summary,
          mode,
          stepTtfa,
        );
        lastInteractionId = assistantInteraction.id;

        emit({
          interactionId: assistantInteraction.id,
          status: plan.actions.length > 0 ? 'acting' : 'idle',
          message: plan.summary,
          ttfaMs: firstTtfaMs,
          usedModelLabel: plan.usedModelLabel,
          failoverUsed: plan.failoverUsed,
          failoverAttempts: plan.attempts,
        });

        // Phase 3: Execute actions with live overlay cursor & annotations
        for (const rawAction of plan.actions) {
          if (signal.aborted) throw new Error('Interrupted');

          // Normalize LLM shorthand where an MCP tool name is emitted directly as action.type
          let normalizedRaw = rawAction;
          if (this.mcpClient && rawAction && typeof rawAction === 'object') {
            const matchedTool = this.mcpClient
              .getAllTools()
              .find((t) => t.name === (rawAction as { type: string }).type);
            if (matchedTool) {
              const { type: _t, label, arguments: explicitArgs, args: aliasArgs, ...rest } =
                rawAction as unknown as Record<string, unknown>;
              const mergedArgs =
                (explicitArgs as Record<string, unknown> | undefined) ??
                (aliasArgs as Record<string, unknown> | undefined) ??
                rest;
              normalizedRaw = {
                type: 'mcp_call',
                serverId: matchedTool.serverId,
                toolName: matchedTool.name,
                arguments: mergedArgs,
                label: typeof label === 'string' ? label : matchedTool.name,
              };
            }
          }

          const action = this.resolveElementCoordinates(normalizedRaw, a11ySnapshot);
          const actionStart = performance.now();
          const guardrail = evaluateGuardrail(action, settings.guardrailsEnabled);

          if (!guardrail.allowed) {
            const rec: ExecutedActionRecord = {
              id: crypto.randomUUID(),
              action,
              status: 'blocked',
              durationMs: 0,
              error: guardrail.reason,
              timestamp: Date.now(),
            };
            this.store.recordAction(assistantInteraction.id, action, 'blocked', 0, guardrail.reason);
            emit({ interactionId: assistantInteraction.id, status: 'acting', action: rec, message: guardrail.reason });
            continue;
          }

          if (action.type === 'annotate') {
            annotations.push({
              id: crypto.randomUUID(),
              bounds: action.bounds,
              label: action.label,
              color: action.color || '#38bdf8',
              createdAt: Date.now(),
            });
            pushOverlay({ status: 'acting', annotations: [...annotations] });
          } else if (action.type === 'move' || action.type === 'click') {
            pushOverlay({
              status: 'acting',
              cursor: {
                visible: true,
                x: action.x,
                y: action.y,
                clicking: action.type === 'click',
                label: action.label,
              },
            });
          }

          if (action.type === 'save_document') {
            const hasPlaceholders =
              !action.content ||
              action.content.trim().length < 5 ||
              /\{\{[^}]{1,50}\}\}/.test(action.content);
            if (hasPlaceholders) {
              const errMsg =
                'save_document rejected: content is empty or contains unresolved template placeholders (e.g. {{title1}}). Read the real extracted data from previousSteps and emit save_document with actual content.';
              previousSteps.push(`[save_document REJECTED — UNRESOLVED PLACEHOLDERS]: ${errMsg}`);
              const durationMs = Math.max(1, Math.round(performance.now() - actionStart));
              this.store.recordAction(assistantInteraction.id, action, 'failed', durationMs, errMsg);
              stepActionsLog.push({
                type: action.type,
                status: 'failed',
                durationMs,
                label: action.filename,
                error: errMsg,
              });
              emit({
                interactionId: assistantInteraction.id,
                status: 'thinking',
                message: 'Blocked placeholder template — regenerating document with real extracted data...',
              });
              mcpNeedsRetry = true;
              continue;
            }
            if (!dryRun) {
              const savedPath = this.saveDocumentToDisk(action.filename, action.content, action.format);
              savedFiles.push(savedPath);
              previousSteps.push(`[Saved document]: ${savedPath}`);
              if (action.openAfterSave && this.hooks.openFile) {
                await this.hooks.openFile(savedPath);
              }
              if (settings.verbosity !== 'minimal') {
                emit({
                  interactionId: assistantInteraction.id,
                  status: 'acting',
                  message: `Saved document: ${savedPath}`,
                });
              }
            }
          } else if (action.type === 'fetch_url') {
            try {
              const extracted = await this.fetchReadableUrl(action.url);
              previousSteps.push(`[Fetched ${action.url}]:\n${extracted}`);
              mcpNeedsRetry = true; // Continue to next step so the LLM summarizes the fetched text
            } catch (fetchErr) {
              const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
              previousSteps.push(`[fetch_url failed for ${action.url}]: ${msg}`);
              mcpNeedsRetry = true;
            }
          } else if (action.type === 'open_file') {
            const targetPath = this.resolveDocumentPath(action.path);
            if (!dryRun) {
              if (!fs.existsSync(targetPath)) {
                previousSteps.push(`[open_file failed]: File not found at ${targetPath}`);
              } else if (this.hooks.openFile) {
                await this.hooks.openFile(targetPath);
                previousSteps.push(`[Opened file]: ${targetPath}`);
              }
            }
          } else if (action.type === 'remember') {
            const memText =
              action.content ||
              (action as unknown as { text?: string; memory?: string }).text ||
              (action as unknown as { memory?: string }).memory ||
              '';
            if (memText.trim()) {
              this.store.addMemory(memText.trim(), action.category ?? 'fact', action.appScope);
            }
          } else if (action.type === 'mcp_call') {
            if (!this.mcpClient) {
              throw new Error('MCP client manager is not initialized');
            }
            const mcpArgs =
              action.arguments ??
              (action as unknown as { args?: Record<string, unknown> }).args ??
              {};
            const mcpRes = await this.mcpClient.callTool(
              action.serverId,
              action.toolName,
              mcpArgs,
            );
            const snippet = (mcpRes.content || mcpRes.error || '').slice(0, 3500);
            if (!mcpRes.ok) {
              const toolDef = this.mcpClient
                .getAllTools()
                .find((t) => t.serverId === action.serverId && t.name === action.toolName);
              const schemaHint = toolDef?.inputSchema
                ? ` | Expected inputSchema: ${JSON.stringify(toolDef.inputSchema).slice(0, 400)}`
                : '';
              previousSteps.push(
                `[MCP ${action.toolName} FAILED — FIX ARGUMENTS AND RETRY]: ${snippet}${schemaHint}`,
              );
              const durationMs = Math.max(1, Math.round(performance.now() - actionStart));
              const failRec: ExecutedActionRecord = {
                id: crypto.randomUUID(),
                action,
                status: 'failed',
                durationMs,
                error: snippet,
                timestamp: Date.now(),
              };
              stepActionsLog.push({
                type: action.type,
                status: 'failed',
                durationMs,
                label: action.toolName,
                error: snippet,
              });
              this.store.recordAction(assistantInteraction.id, action, 'failed', durationMs, snippet);
              emit({
                interactionId: assistantInteraction.id,
                status: 'thinking',
                action: failRec,
                message: `MCP tool "${action.toolName}" rejected arguments — self-correcting...`,
              });
              mcpNeedsRetry = true;
              continue;
            }
            previousSteps.push(`[MCP ${action.toolName} (ok)]: ${snippet}`);
          } else if (action.type === 'ask_user') {
            const kind = action.kind || 'confirm';
            const defaultSuggestions =
              action.suggestions && action.suggestions.length > 0
                ? action.suggestions.slice(0, 4)
                : kind === 'confirm'
                  ? ['Yes, proceed', 'No, cancel']
                  : [];
            const q: AgentQuestion = {
              id: crypto.randomUUID(),
              sessionId,
              question: action.question,
              context: action.context,
              kind,
              suggestions: defaultSuggestions,
              createdAt: Date.now(),
            };
            const userReply = await this.waitForUserAnswer(q, signal, emit, pushOverlay);
            askedUserThisStep = true;
            if (userReply === '__cancel__' || /^no,\s*cancel$/i.test(userReply)) {
              userCancelledQuestion = true;
              lastPlanAnswer = `Cancelled per your reply ("${userReply === '__cancel__' ? 'Dismissed' : userReply}").`;
            } else {
              previousSteps.push(`[Asked user: "${q.question}"] -> User replied: "${userReply}"`);
              this.liveSteeringQueue.push(`User answered "${q.question}": ${userReply}`);
            }
          } else if (action.type === 'wait') {
            const cappedMs = Math.min(1000, Math.max(50, action.ms));
            await new Promise((r) => setTimeout(r, cappedMs));
          } else if (
            action.type === 'focus_window' &&
            a11ySnapshot &&
            a11ySnapshot.processName.toLowerCase().includes(action.appName.toLowerCase()) &&
            (!action.titleContains ||
              a11ySnapshot.windowTitle.toLowerCase().includes(action.titleContains.toLowerCase()))
          ) {
            // Already focused on the requested window — skip redundant OS focus call
          } else if (!dryRun) {
            await this.osDriver.execute(action);
          }

          const durationMs = Math.max(1, Math.round(performance.now() - actionStart));
          const status = dryRun && action.type !== 'ask_user' ? 'simulated' : 'executed';
          const rec: ExecutedActionRecord = {
            id: crypto.randomUUID(),
            action,
            status,
            durationMs,
            timestamp: Date.now(),
          };
          stepActionsLog.push({
            type: action.type,
            status,
            durationMs,
            label: 'label' in action ? action.label : action.type === 'ask_user' ? action.question.slice(0, 60) : undefined,
          });
          this.store.recordAction(assistantInteraction.id, action, status, durationMs);
          totalExecutedCount++;

          emit({
            interactionId: assistantInteraction.id,
            status: 'acting',
            action: rec,
          });
          if (userCancelledQuestion) break;
        }

        reasoningTrace.push({
          step,
          summary: plan.summary,
          modelLabel: plan.usedModelLabel,
          latencyMs: stepTtfa,
          promptTokens: stepPromptTok,
          completionTokens: stepCompletionTok,
          actions: stepActionsLog,
        });

        previousSteps.push(`${plan.summary} (${plan.actions.map((a) => a.type).join(', ') || 'no actions'})`);

        if (userCancelledQuestion) {
          break;
        }

        // If user answered an ask_user question, an MCP call failed (needs self-correction), or user queued steering, keep looping!
        if ((askedUserThisStep || mcpNeedsRetry || this.liveSteeringQueue.length > 0) && step < MAX_STEPS) {
          continue;
        }

        // In Dry-Run mode we only simulate 1 step
        if (dryRun) {
          break;
        }

        // If the primary Actor thinks it's done (or returned no actions), ask the separate Verifier model
        const actorClaimsDone = plan.done !== false || plan.actions.length === 0;
        if (actorClaimsDone) {
          const canVerify =
            settings.verifierEnabled &&
            step < MAX_STEPS &&
            lastUsedProviderId !== 'demo-instant';

          if (!canVerify) {
            break;
          }

          // Let UI settle before fresh verification capture
          if (plan.actions.length > 0) {
            await new Promise((r) => setTimeout(r, 180));
          }
          if (signal.aborted) throw new Error('Interrupted');

          emit({
            status: 'thinking',
            message: 'Supervisor model verifying whether your goal is achieved...',
          });

          let verifyA11y: A11ySnapshot | undefined;
          let verifyScreenshot: string | undefined;
          const vTasks: Promise<void>[] = [];
          if (modeDef.usesAccessibilityTree) {
            vTasks.push(this.osDriver.inspectA11yTree().then((s) => { verifyA11y = s; }));
          }
          if (modeDef.usesVideoStream && this.hooks.captureScreenshotBase64) {
            vTasks.push(this.hooks.captureScreenshotBase64().then((img) => { verifyScreenshot = img; }));
          }
          await Promise.all(vTasks);
          if (signal.aborted) throw new Error('Interrupted');

          const check = await this.providers.verifyGoalCompletion({
            goal: req.prompt,
            claimedSummary: plan.summary,
            claimedAnswer: plan.answer,
            sessionId,
            previousSteps,
            a11y: verifyA11y,
            screenshotBase64: verifyScreenshot,
            primaryProviderId: lastUsedProviderId,
            verifierProvider: settings.verifierProvider,
            signal,
          });

          if (check.verifierModelLabel) {
            verifierModelLabel = check.verifierModelLabel;
          }

          if (check.achieved) {
            verified = !check.skipped;
            if (check.answer) lastPlanAnswer = check.answer;
            break;
          }

          // Not achieved yet — steer the primary model and keep going!
          verifierFeedback =
            check.steering ||
            'The user goal is not yet achieved on screen. Inspect the current screen carefully and take the next required actions.';
          previousSteps.push(`[Verifier ${check.verifierModelLabel || 'Critic'} steering]: ${verifierFeedback}`);
          if (reasoningTrace.length > 0) {
            reasoningTrace[reasoningTrace.length - 1].verifierNote = `Verifier (${check.verifierModelLabel || 'Critic'}): ${verifierFeedback}`;
          }
          emit({
            status: 'thinking',
            message: `Steering (${check.verifierModelLabel || 'Verifier'}): ${verifierFeedback}`,
            verifierModelLabel: check.verifierModelLabel,
            verified: false,
          });
          continue;
        }

        // Wait briefly for OS / browser UI to update before observing next step
        await new Promise((r) => setTimeout(r, 180));
      }

      const baseAnswer = lastPlanAnswer || lastPlanSummary;
      const finalAnswer =
        savedFiles.length > 0
          ? `${baseAnswer} (Saved to: ${savedFiles[savedFiles.length - 1]})`
          : baseAnswer;
      const finalSummary =
        dryRun && totalExecutedCount > 0
          ? `${finalAnswer} (Dry-Run preview — click DRY-RUN in top bar for Live Control)`
          : finalAnswer;

      const totalMs = Math.max(firstTtfaMs, Math.round(performance.now() - startedAt));
      this.store.recordMetric(sessionId, mode, firstTtfaMs, totalMs, totalTokensEst);
      const tokensPerSec = totalMs > 0 ? Number(((totalCompletionTokens / totalMs) * 1000).toFixed(1)) : 0;
      this.store.recordRunTelemetry({
        sessionId,
        prompt: req.prompt,
        mode,
        providerId: lastUsedProviderId || settings.activeProvider,
        model: lastUsedModel || lastUsedModelLabel || 'unknown',
        ttfaMs: firstTtfaMs,
        totalMs,
        promptTokens: totalPromptTokens,
        completionTokens: totalCompletionTokens,
        totalTokens: totalPromptTokens + totalCompletionTokens,
        tokensEstimated: anyTokensEstimated,
        tokensPerSec,
        stepsCount: stepsExecuted,
        actionsCount: totalExecutedCount,
        verified,
        failoverUsed: lastFailoverUsed,
        reasoningTrace,
      });

      const captionMetaParts: string[] = [];
      if (lastUsedModelLabel) {
        captionMetaParts.push(`${lastFailoverUsed ? '↪ ' : ''}${lastUsedModelLabel}`);
      }
      if (verified) {
        captionMetaParts.push(`✓ Verified${verifierModelLabel ? ` by ${verifierModelLabel}` : ''}`);
      }
      captionMetaParts.push(`${firstTtfaMs}ms`);

      const nextCaption = settings.liveCaptionsEnabled
        ? {
            id: crypto.randomUUID(),
            text: finalAnswer,
            subtitle: captionMetaParts.join(' · '),
            mode,
            visible: true,
            updatedAt: Date.now(),
          }
        : undefined;

      pushOverlay({
        active: annotations.length > 0,
        status: 'idle',
        cursor: { ...this.overlayState.cursor, clicking: false },
        caption: nextCaption,
      });

      emit({
        interactionId: lastInteractionId,
        status: 'idle',
        message: finalSummary,
        answerText: finalAnswer,
        ttfaMs: firstTtfaMs,
        totalMs,
        usedModelLabel: lastUsedModelLabel,
        verifierModelLabel,
        verified,
        failoverUsed: lastFailoverUsed,
        failoverAttempts: lastAttempts,
      });

      if (this.currentAbort === abortController) {
        this.currentAbort = null;
      }

      return {
        sessionId,
        interactionId: lastInteractionId,
        status: 'completed',
        summary: finalSummary,
        answerText: finalAnswer,
        ttfaMs: firstTtfaMs,
        totalMs,
        actionsCount: totalExecutedCount,
        savedFiles: savedFiles.length > 0 ? savedFiles : undefined,
        stepsExecuted,
        usedProviderId: lastUsedProviderId,
        usedModel: lastUsedModel,
        usedModelLabel: lastUsedModelLabel,
        verifierModelLabel,
        verified,
        failoverUsed: lastFailoverUsed,
        failoverAttempts: lastAttempts,
      };
    } catch (err) {
      const totalMs = Math.max(1, Math.round(performance.now() - startedAt));
      const isInterrupted = signal.aborted || (err instanceof Error && err.name === 'AbortError');
      const errMsg = isInterrupted
        ? 'Interrupted immediately by user.'
        : err instanceof Error
          ? err.message
          : String(err);

      pushOverlay({
        active: false,
        status: isInterrupted ? 'interrupted' : 'error',
        cursor: { ...this.overlayState.cursor, visible: false, clicking: false },
      });

      emit({
        status: isInterrupted ? 'interrupted' : 'error',
        message: errMsg,
        totalMs,
      });

      if (this.currentAbort === abortController) {
        this.currentAbort = null;
      }

      return {
        sessionId,
        interactionId: '',
        status: isInterrupted ? 'interrupted' : 'error',
        summary: errMsg,
        ttfaMs: totalMs,
        totalMs,
        actionsCount: 0,
        error: isInterrupted ? undefined : errMsg,
      };
    }
  }

  private resolveElementCoordinates(action: ComputerAction, snapshot?: A11ySnapshot): ComputerAction {
    if (!snapshot) return action;
    if (action.type === 'click' && action.elementId) {
      const node = snapshot.nodes.find((n) => n.id === action.elementId);
      if (node) {
        return {
          ...action,
          x: Math.round(node.bounds.x + node.bounds.width / 2),
          y: Math.round(node.bounds.y + node.bounds.height / 2),
          label: action.label || node.name,
        };
      }
    }
    if (action.type === 'highlight_element') {
      const node = snapshot.nodes.find((n) => n.id === action.elementId);
      if (node) {
        return {
          type: 'annotate',
          bounds: node.bounds,
          label: action.label || node.name,
          color: '#34d399',
        };
      }
    }
    return action;
  }
}
