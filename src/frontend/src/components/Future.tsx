import { Button, Dialog } from "@radix-ui/themes";
export function Future({ label }: { label: string }) {
  return (
    <Dialog.Root>
      <Dialog.Trigger>
        <Button variant="soft" color="gray">
          {label}
          <span className="soon">Coming soon</span>
        </Button>
      </Dialog.Trigger>
      <Dialog.Content maxWidth="420px">
        <Dialog.Title>{label}</Dialog.Title>
        <Dialog.Description>
          This feature is on its way. You can explore the meeting experience in
          Meeting preview.
        </Dialog.Description>
        <div className="dialog-actions flex justify-end gap-3">
          <Dialog.Close>
            <Button>Got it</Button>
          </Dialog.Close>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  );
}
