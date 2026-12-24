import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TextInputInstance } from "react-native";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaFrame } from "react-native-safe-area-context";
import { VALUE_FILL } from "@/components/form/form";
import { Text } from "@/components/ui/text";
import { TextInput } from "@/components/ui/text-input";
import { useColor } from "@/hooks/use-color";
import { cn } from "@/lib/utils";
import { whenWindowFocused } from "@/lib/window-focus";

interface Button {
  disabled?: boolean;
  /** Gets what was typed, in the shape iOS gives it for each `prompt`. */
  onPress?: (typed?: unknown) => void;
  style?: "cancel" | "default" | "destructive";
  text: string;
}

interface Question {
  buttons: Button[];
  message?: string;
  /** The fields to fill in, by iOS's name for them. */
  prompt?: "login-password" | "secure-text";
  title: string;
}

/** The last one is on screen. */
let questions: readonly Question[] = [];
let redraw: (() => void) | null = null;

function setQuestions(next: readonly Question[]) {
  questions = next;
  redraw?.();
}

function subscribe(onChange: () => void) {
  redraw = onChange;
  return () => {
    redraw = null;
  };
}

function ask(question: Question) {
  // Back pressed twice asks twice, before the first question is on screen.
  const { message, title } = question;
  if (
    questions.some((each) => each.title === title && each.message === message)
  ) {
    return;
  }
  setQuestions([...questions, question]);
}

/**
 * React Native's own alert draws three buttons at most on Android and drops
 * the rest, Cancel among them. It has no `prompt` there.
 */
export const Alert = {
  alert(title: string, message?: string, buttons?: Button[]) {
    ask({ buttons: buttons ?? [{ text: "OK" }], message, title });
  },
  prompt(
    title: string,
    message: string,
    buttons: Button[],
    prompt: Question["prompt"]
  ) {
    ask({ buttons, message, prompt, title });
  },
};

const FIELD = "text-foreground h-12 rounded-2xl px-4 font-sans text-[16px]";

function QuestionCard({
  onAnswer,
  question: { buttons, message, prompt, title },
}: {
  onAnswer: (button: Button, typed?: unknown) => void;
  question: Question;
}) {
  const placeholderColor = useColor("textMuted");
  const loginField = useRef<TextInputInstance>(null);
  const passwordField = useRef<TextInputInstance>(null);
  // Only a window with the focus gets a keyboard, and nothing says when this
  // one has it: up to 400 ms after it opens, on an emulator.
  useEffect(() => {
    const timer = setTimeout(
      () => (loginField.current ?? passwordField.current)?.focus(),
      500
    );
    return () => clearTimeout(timer);
  }, []);
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const answer = (button: Button) =>
    onAnswer(
      button,
      prompt === "login-password" ? { login, password } : password
    );
  const send = buttons.find(({ style }) => style !== "cancel");
  return (
    <View
      className="border-border bg-card dark:bg-secondary max-h-full w-full max-w-[360px] rounded-[28px]"
      style={{ borderWidth: StyleSheet.hairlineWidth }}
    >
      <ScrollView
        className="grow-0"
        contentContainerClassName="gap-5 p-5"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1.5 px-1">
          <Text
            accessibilityRole="header"
            className="font-sans-medium text-[19px]"
          >
            {title}
          </Text>
          {message ? (
            <Text className="text-muted-foreground text-[15px]">{message}</Text>
          ) : null}
        </View>
        {prompt ? (
          <View className="gap-2">
            {prompt === "login-password" ? (
              <TextInput
                accessibilityLabel="Email"
                autoCapitalize="none"
                autoComplete="email"
                className={cn(VALUE_FILL, FIELD)}
                keyboardType="email-address"
                onChangeText={setLogin}
                onSubmitEditing={() => passwordField.current?.focus()}
                placeholder="Email"
                placeholderTextColor={placeholderColor}
                ref={loginField}
                returnKeyType="next"
                submitBehavior="submit"
              />
            ) : null}
            <TextInput
              accessibilityLabel="Password"
              autoCapitalize="none"
              autoComplete="current-password"
              className={cn(VALUE_FILL, FIELD)}
              onChangeText={setPassword}
              onSubmitEditing={() => send && answer(send)}
              placeholder="Password"
              placeholderTextColor={placeholderColor}
              ref={passwordField}
              secureTextEntry
            />
          </View>
        ) : null}
        <View
          className={cn("gap-2", buttons.length <= 2 && "flex-row flex-wrap")}
        >
          {buttons.map((button) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: button.disabled }}
              className={cn(
                VALUE_FILL,
                "min-h-12 grow items-center justify-center rounded-full px-4 py-2 active:opacity-60",
                button.disabled && "opacity-40"
              )}
              disabled={button.disabled}
              key={button.text}
              onPress={() => answer(button)}
            >
              <Text
                className={cn(
                  "font-sans-medium text-center text-[16px]",
                  button.style === "destructive" && "text-destructive"
                )}
              >
                {button.text}
              </Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

export function AlertHost() {
  const { height } = useSafeAreaFrame();
  const question = useSyncExternalStore(subscribe, () => questions.at(-1));
  if (!question) {
    return null;
  }
  function answer(button: Button | undefined, typed?: unknown) {
    const press = () => button?.onPress?.(typed);
    const others = questions.filter((each) => each !== question);
    setQuestions(others);
    if (others.length > 0) {
      press();
      return;
    }
    // The answer may open a field.
    whenWindowFocused(press);
  }
  // Back answers as Cancel does, and a tap outside if nothing can be typed.
  const cancel = () =>
    answer(question.buttons.find(({ style }) => style === "cancel"));
  return (
    <Modal
      animationType="fade"
      navigationBarTranslucent
      onRequestClose={cancel}
      statusBarTranslucent
      transparent
    >
      <KeyboardAvoidingView
        behavior="padding"
        className="items-center justify-center p-8"
        // Not `flex-1`: for its first frames a modal is short of the window by
        // both bars' height, and the question jumped.
        style={{ height }}
      >
        <Pressable
          className="absolute inset-0 bg-black/40"
          importantForAccessibility="no"
          onPress={question.prompt ? undefined : cancel}
        />
        <QuestionCard
          key={question.title}
          onAnswer={answer}
          question={question}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}
