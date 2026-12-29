import {
  taskQuestionAtom,
  useTaskMutations,
} from "@kompose/state/hooks/use-tasks";
import { useAtom } from "jotai";
import React from "react";
import { Alert } from "react-native";

/**
 * Asks what an update to a task with subtasks waits on (`taskQuestionAtom`)
 * and sends it with the answer. Mounted once with the app, since the page
 * or row that asked may be gone by then.
 */
export function TaskQuestionAlerts() {
  const [question, setQuestion] = useAtom(taskQuestionAtom);
  const { updateTaskOrAsk } = useTaskMutations();
  // An alert is opened by a call, not drawn.
  React.useEffect(() => {
    if (!question) {
      return;
    }
    setQuestion(null);
    // Through the same check, so finishing can go on to ask about the dates.
    const answer = (value: boolean) =>
      updateTaskOrAsk({ ...question.update, [question.flag]: value });
    const cancel = () => {
      if (question.rest) {
        updateTaskOrAsk(question.rest);
      }
    };
    Alert.alert(
      question.title,
      question.message,
      question.flag === "completeOpenSubtasks"
        ? [
            { onPress: () => answer(true), text: "Finish all" },
            { onPress: () => answer(false), text: "No, just this task" },
            { onPress: cancel, style: "cancel", text: "Cancel" },
          ]
        : [
            { onPress: cancel, style: "cancel", text: "Keep old dates" },
            { onPress: () => answer(true), text: "Move subtasks" },
          ]
    );
  }, [question, setQuestion, updateTaskOrAsk]);
  return null;
}
