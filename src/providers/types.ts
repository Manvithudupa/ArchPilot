export interface GenerateInput {
  system?: string;
  prompt: string;
  maxTokens?: number;
}

export interface LanguageModelProvider {
  name: string;
  generate(input: GenerateInput): Promise<string>;
}
