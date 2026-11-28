import { StyleSheet, View } from 'react-native';

import { Button } from '../../components/ui/Button';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { space } from '../../theme';
import type { InRoomQuestion } from './roomsModel';

export interface InRoomDialogProps {
  /** The question (roomsModel inRoomQuestionOf); null: nothing to ask. */
  question: InRoomQuestion | null;
  visible: boolean;
  /** Leave the place I am in (the entry again, with leaveRoom: true). */
  onLeave: () => void;
  /** Stay where I am (also the scrim, Android's back and the escape gesture). */
  onStay: () => void;
  onExited?: () => void;
  testID?: string;
}

/**
 * One place per account (rooms spec 9.7): "לעבור לחדר של Dana?", "לצאת מהחדר ולחפש משחק מדורג?". The gold
 * button is the one the question proposes, except when leaving would close my room on its guests: then the safe
 * choice, "הישאר", is the gold one (17.5: confirms put the safe choice in gold), and leaving is the plain button
 * above it. A running ranked game is a notice only ("הבנתי"). Every way out of the dialog that is not a button
 * (the scrim, Android's back) stays.
 */
export function InRoomDialog({
  question,
  visible,
  onLeave,
  onStay,
  onExited,
  testID = 'in-room-question',
}: InRoomDialogProps) {
  if (!question) return null;
  if (question.notice || question.safeFirst)
    return (
      <ConfirmModal
        visible={visible}
        title={question.title}
        body={question.body}
        confirmLabel={question.stay}
        onConfirm={onStay}
        onCancel={onStay}
        onExited={onExited}
        placement="center"
        icon="links"
        notice
        testID={testID}
      >
        {question.notice ? null : (
          <View style={styles.leave}>
            <Button
              label={question.leave}
              onPress={onLeave}
              variant="secondary"
              size="modal"
              testID={`${testID}-leave`}
            />
          </View>
        )}
      </ConfirmModal>
    );
  return (
    <ConfirmModal
      visible={visible}
      title={question.title}
      body={question.body}
      confirmLabel={question.leave}
      cancelLabel={question.stay}
      onConfirm={onLeave}
      onCancel={onStay}
      onExited={onExited}
      placement="center"
      icon="links"
      testID={testID}
    />
  );
}

const styles = StyleSheet.create({
  leave: { marginTop: space[4] },
});
