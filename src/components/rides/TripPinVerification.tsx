import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { passengerSecurityService } from "@/services/passengerSecurityService";

interface TripPinVerificationProps {
  rideId: string;
  role: "passenger" | "driver";
  onVerified?: () => void;
}

export default function TripPinVerification({ rideId, role, onVerified }: TripPinVerificationProps) {
  const [pin, setPin] = useState("");
  const [invalid, setInvalid] = useState(false);
  const { user } = useAuth();
  const client = useQueryClient();
  const queryKey = ["ride-pin", rideId, role, user?.id];
  const state = useQuery({
    queryKey,
    queryFn: () => passengerSecurityService.getTripPin(rideId),
    refetchInterval: 10_000,
    gcTime: 0,
  });
  const refresh = useMutation({
    mutationFn: () => passengerSecurityService.getTripPin(rideId, true),
    onSuccess: (value) => client.setQueryData(queryKey, value),
  });
  const verify = useMutation({
    mutationFn: () => passengerSecurityService.verifyTripPin(rideId, pin),
    onSuccess: async (verified) => {
      setInvalid(!verified);
      setPin("");
      await client.invalidateQueries({ queryKey });
    },
  });

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{role === "passenger" ? "Your trip PIN" : "Verify passenger PIN"}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {state.isPending ? <p role="status">Loading PIN...</p>
          : state.isError ? <p role="alert">Could not load the trip PIN.</p>
          : state.data.verified ? <>
              <p>Passenger PIN verified.</p>
              {role === "driver" && <Button type="button" disabled={!onVerified} onClick={onVerified}>Start Trip</Button>}
            </>
          : role === "passenger" ? <>
              <p className="text-sm text-muted-foreground">Share this PIN with your assigned driver at pickup.</p>
              <p className="text-3xl font-mono font-bold tracking-widest">{state.data.pin_code ?? "Unavailable"}</p>
              {state.data.attempts >= 3 && <Button type="button" variant="outline" disabled={refresh.isPending}
                onClick={() => refresh.mutate()}>Get a new PIN</Button>}
              {refresh.isError && <p role="alert">Could not refresh your PIN.</p>}
            </>
          : <>
              <p className="text-sm text-muted-foreground">Ask the passenger for their four-digit PIN.</p>
              <InputOTP aria-label="Passenger PIN" inputMode="numeric" value={pin}
                onChange={(value) => setPin(value.replace(/\D/g, ""))} maxLength={4}>
                <InputOTPGroup>
                  {[0, 1, 2, 3].map((index) => <InputOTPSlot key={index} index={index} />)}
                </InputOTPGroup>
              </InputOTP>
              {state.data.attempts >= 3 ? <p role="alert">Ask the passenger to get a new PIN.</p>
                : invalid ? <p role="alert">PIN did not match. Ask the passenger to check their current code.</p>
                : verify.isError ? <p role="alert">Could not verify the PIN. Try again.</p> : null}
              <Button type="button" disabled={pin.length !== 4 || verify.isPending || state.data.attempts >= 3}
                onClick={() => { setInvalid(false); verify.mutate(); }}>Verify PIN</Button>
            </>}
      </CardContent>
    </Card>
  );
}
